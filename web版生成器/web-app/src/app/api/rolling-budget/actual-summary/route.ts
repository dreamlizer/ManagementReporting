import path from "node:path";
import { NextResponse } from "next/server";
import { ALL_MONTHS } from "../../../_lib/months";
import { getProjectPaths, missingRequiredPaths, runPythonScript } from "../../_shared/execution";
import { cleanupTempDir, createTempWorkDir, jsonError, parseYear } from "../../_shared/http";
import { appendMonthFileArgs, hasMonthUpload, saveMonthUploads } from "../../_shared/month-uploads";
import { arrayOrEmpty, describeMissingRequiredFiles, parseGeneratedSummary } from "../../_shared/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type SheetCheck = {
  month: number;
  targetSheet: string;
  publishAmount: number;
  grossProfit: number;
  laborCostSubtotal: number;
  operatingExpenseTotal: number;
  profit: number;
};

type ValidationSummary = {
  generatedFile: string;
  generatedAt: string;
  notes: string[];
  monthChecks: unknown[];
  sheetChecks: SheetCheck[];
};

const DIR_TEMPLATES = "templates";
const FILE_TEMPLATE = "分部门分月决算.xlsx";
const PYTHON_TIMEOUT_MS = 90_000;
const METRIC_KEYS = ["publishAmount", "grossProfit", "laborCostSubtotal", "operatingExpenseTotal", "profit"] as const;
const SOURCE_AMOUNT_TO_WAN = 10_000;

function parseSummaryFromStdout(stdout: string, fileName: string): ValidationSummary {
  return parseGeneratedSummary<Partial<ValidationSummary>, ValidationSummary>(stdout, fileName, (payload, base) => ({
    ...base,
    monthChecks: arrayOrEmpty<unknown>(payload?.monthChecks),
    sheetChecks: arrayOrEmpty<SheetCheck>(payload?.sheetChecks)
  }));
}

function buildOverview(summary: ValidationSummary) {
  const overview = {
    publishAmount: 0,
    grossProfit: 0,
    laborCostSubtotal: 0,
    operatingExpenseTotal: 0,
    profit: 0
  };
  const monthly = Object.fromEntries(METRIC_KEYS.map((key) => [key, Array.from({ length: 12 }, () => 0)])) as Record<
    (typeof METRIC_KEYS)[number],
    number[]
  >;

  for (const row of summary.sheetChecks) {
    if (row.targetSheet !== "集团") continue;
    const monthIndex = Number(row.month) - 1;
    if (monthIndex < 0 || monthIndex >= 12) continue;
    for (const key of METRIC_KEYS) {
      const value = Number(row[key] ?? 0) / SOURCE_AMOUNT_TO_WAN;
      monthly[key][monthIndex] = Number.isFinite(value) ? value : 0;
      overview[key] += monthly[key][monthIndex];
    }
  }

  return { overview, monthly };
}

export async function POST(req: Request) {
  const tmpDir = await createTempWorkDir("rolling-budget-actual");

  try {
    const formData = await req.formData();
    const parsedYear = parseYear(formData);
    if (!parsedYear.ok) return parsedYear.response;

    if (!hasMonthUpload(formData, ALL_MONTHS)) {
      return NextResponse.json({ error: "请先选择已决算成果历史。" }, { status: 400 });
    }

    const uploadPaths = await saveMonthUploads(formData, ALL_MONTHS, tmpDir);
    const { projectRoot, scriptsDir } = getProjectPaths();
    const builderScript = path.join(scriptsDir, "build_dept_by_month_from_final.py");
    const templatePath = path.join(projectRoot, DIR_TEMPLATES, FILE_TEMPLATE);
    const outputPath = path.join(tmpDir, `${parsedYear.value}年滚动预测-已决算摘要.xlsx`);

    const missing = await missingRequiredPaths([
      { label: "builder script", value: builderScript },
      { label: "template workbook", value: templatePath }
    ]);
    if (missing.length) return jsonError(describeMissingRequiredFiles(missing));

    const args = ["--year", String(parsedYear.value), "--template", templatePath, "--output", outputPath, "--summary-json"];
    appendMonthFileArgs(args, ALL_MONTHS, uploadPaths);

    const stdout = await runPythonScript(builderScript, args, scriptsDir, { timeoutMs: PYTHON_TIMEOUT_MS });
    const summary = parseSummaryFromStdout(stdout, path.basename(outputPath));
    const { overview, monthly } = buildOverview(summary);
    return NextResponse.json({ summary, overview, monthly });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError(message.replace(/\s+/g, " ").trim());
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
