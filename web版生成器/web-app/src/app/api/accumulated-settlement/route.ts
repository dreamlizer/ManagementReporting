import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { ALL_MONTHS } from "../../_lib/months";
import {
  getProjectPaths,
  missingRequiredPaths,
  runPythonScript
} from "../_shared/execution";
import { cleanupTempDir, createEncodedJsonHeaders, createTempWorkDir, createWorkbookResponse, jsonError, parseYearMonth } from "../_shared/http";
import { appendMonthFileArgs, monthsWithUploads, saveMonthUploads } from "../_shared/month-uploads";
import { describeMissingRequiredFiles, parseGeneratedSummary } from "../_shared/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const DIR_TEMPLATES = "templates";
const FILE_TEMPLATE = "累计决算模版.xlsx";
const PYTHON_TIMEOUT_MS = 90_000;

type AccumulatedOverview = {
  publishAmount: number;
  grossProfit: number;
  laborCostSubtotal: number;
  profit: number;
};

type AccumulatedSummary = {
  generatedFile: string;
  generatedAt: string;
  notes: string[];
  overview: AccumulatedOverview | null;
};

function simplifyPythonError(message: string): string {
  const runtimeMatch = message.match(/RuntimeError:\s*(.+)$/ms);
  if (runtimeMatch?.[1]) {
    return runtimeMatch[1].trim();
  }
  if (message.includes("Timed out after")) {
    return "导出累计决算表超时，已主动中止。请先确认当月与历史月文件是否完整，再重试。";
  }
  return message.replace(/\s+/g, " ").trim();
}

function parseSummaryFromStdout(stdout: string, fileName: string): AccumulatedSummary {
  return parseGeneratedSummary<Partial<AccumulatedSummary> & { overview?: Partial<AccumulatedOverview> | null }, AccumulatedSummary>(
    stdout,
    fileName,
    (payload, base) => {
      const overview =
        payload?.overview &&
        Number.isFinite(payload.overview.publishAmount) &&
        Number.isFinite(payload.overview.grossProfit) &&
        Number.isFinite(payload.overview.laborCostSubtotal) &&
        Number.isFinite(payload.overview.profit)
          ? {
              publishAmount: Number(payload.overview.publishAmount),
              grossProfit: Number(payload.overview.grossProfit),
              laborCostSubtotal: Number(payload.overview.laborCostSubtotal),
              profit: Number(payload.overview.profit)
            }
          : null;

      return {
        ...base,
        overview
      };
    }
  );
}

export async function POST(req: Request) {
  const tmpDir = await createTempWorkDir("accumulated-settlement");

  try {
    const formData = await req.formData();
    const period = parseYearMonth(formData);
    if (!period.ok) return period.response;
    const { year, month: currentMonth } = period.value;

    const expectedMonths = ALL_MONTHS.filter((month) => month <= currentMonth);
    const uploadPaths = await saveMonthUploads(formData, expectedMonths, tmpDir);

    const uploadedMonths = new Set(monthsWithUploads(expectedMonths, uploadPaths));
    const missingMonths = expectedMonths.filter((month) => !uploadedMonths.has(month));
    if (missingMonths.length > 0) {
      const monthText = missingMonths.map((month) => `${month}月`).join("、");
      return NextResponse.json({ error: `导出累计决算前，请先补齐这些月份：${monthText}。` }, { status: 400 });
    }

    const { projectRoot, scriptsDir } = getProjectPaths();
    const builderScript = path.join(scriptsDir, "build_accumulated_settlement_from_monthly.py");
    const templatePath = path.join(projectRoot, DIR_TEMPLATES, FILE_TEMPLATE);
    const outputFileName = `${year}年1月~${currentMonth}月累计决算.xlsx`;
    const outputPath = path.join(tmpDir, outputFileName);

    const requiredPaths = [
      { label: "builder script", value: builderScript },
      { label: "template workbook", value: templatePath }
    ];
    const missing = await missingRequiredPaths(requiredPaths);
    if (missing.length) {
      return jsonError(describeMissingRequiredFiles(missing));
    }

    const scriptArgs = [
      "--year",
      String(year),
      "--template",
      templatePath,
      "--output",
      outputPath,
      "--summary-json"
    ];
    appendMonthFileArgs(scriptArgs, expectedMonths, uploadPaths);

    const stdout = await runPythonScript(builderScript, scriptArgs, scriptsDir, { timeoutMs: PYTHON_TIMEOUT_MS });
    const output = await fs.readFile(outputPath);
    const summary = parseSummaryFromStdout(stdout, outputFileName);

    return createWorkbookResponse(output, outputFileName, {
      ...createEncodedJsonHeaders("X-Accumulated-Summary", summary)
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError(simplifyPythonError(message));
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
