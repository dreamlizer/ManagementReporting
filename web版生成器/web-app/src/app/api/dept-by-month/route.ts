import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { ALL_MONTHS, monthSlotKey } from "../../_lib/months";
import {
  getProjectPaths,
  isUploadedFile,
  missingRequiredPaths,
  runPythonScript
} from "../_shared/execution";
import { cleanupTempDir, createEncodedJsonHeaders, createTempWorkDir, createWorkbookResponse, jsonError, parseYear } from "../_shared/http";
import { saveStageTwoHistory } from "../_shared/history-store";
import { appendMonthFileArgs, hasMonthUpload, monthsWithUploads, saveMonthUploads } from "../_shared/month-uploads";
import { arrayOrEmpty, describeMissingRequiredFiles, parseGeneratedSummary } from "../_shared/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type MonthCheck = {
  month: number;
  status: "pass" | "warn" | "pending";
  status_label: string;
  fileName: string;
  note: string;
  sheetCount: number;
  copiedCells: number;
  formulaCells: number;
  mismatches: number;
};

type SheetCheck = {
  month: number;
  targetSheet: string;
  sourceCol: string;
  sourceLabel: string;
  targetCol: string;
  copiedCells: number;
  formulaCells: number;
  publishAmount: number;
  grossProfit: number;
  laborCostSubtotal: number;
  operatingExpenseTotal: number;
  profit: number;
  status: "pass" | "warn" | "pending";
  status_label: string;
};

type ValidationSummary = {
  generatedFile: string;
  generatedAt: string;
  notes: string[];
  monthChecks: MonthCheck[];
  sheetChecks: SheetCheck[];
};

const DIR_TEMPLATES = "templates";
const FILE_TEMPLATE = "分部门分月决算.xlsx";
const PYTHON_TIMEOUT_MS = 90_000;

function simplifyPythonError(message: string): string {
  const runtimeMatch = message.match(/RuntimeError:\s*(.+)$/ms);
  if (runtimeMatch?.[1]) {
    return runtimeMatch[1].trim();
  }
  if (message.includes("Timed out after")) {
    return "第二阶段解析超时，已主动中止。请先确认上传的是正式月度决算文件；如果仍然卡住，我再继续查具体脚本。";
  }
  if (message.includes("File is not a zip file") || message.includes("BadZipFile")) {
    return "上传的文件不是有效的 Excel 工作簿。请确认拖入的是已保存完成的正式月度决算文件，而不是空文件、临时文件或错误格式文件。";
  }
  return message.replace(/\s+/g, " ").trim();
}

function parseSummaryFromStdout(stdout: string, fileName: string): ValidationSummary {
  return parseGeneratedSummary<Partial<ValidationSummary>, ValidationSummary>(stdout, fileName, (payload, base) => ({
    ...base,
    monthChecks: arrayOrEmpty<MonthCheck>(payload?.monthChecks),
    sheetChecks: arrayOrEmpty<SheetCheck>(payload?.sheetChecks)
  }));
}

export async function POST(req: Request) {
  const tmpDir = await createTempWorkDir("dept-by-month");

  try {
    const formData = await req.formData();
    const parsedYear = parseYear(formData);
    if (!parsedYear.ok) return parsedYear.response;
    const year = parsedYear.value;

    if (!hasMonthUpload(formData, ALL_MONTHS)) {
      return NextResponse.json({ error: "请至少上传 1 个月度决算文件。" }, { status: 400 });
    }

    const uploadPaths = await saveMonthUploads(formData, ALL_MONTHS, tmpDir);

    const { projectRoot, scriptsDir } = getProjectPaths();
    const builderScript = path.join(scriptsDir, "build_dept_by_month_from_final.py");
    const templatePath = path.join(projectRoot, DIR_TEMPLATES, FILE_TEMPLATE);
    const uploadedMonths = monthsWithUploads(ALL_MONTHS, uploadPaths);
    const endMonth = Math.max(...uploadedMonths);
    const outputFileName = `${year}年1月~${endMonth}月部门分月汇总表.xlsx`;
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
    appendMonthFileArgs(scriptArgs, ALL_MONTHS, uploadPaths);

    const stdout = await runPythonScript(builderScript, scriptArgs, scriptsDir, { timeoutMs: PYTHON_TIMEOUT_MS });
    const output = await fs.readFile(outputPath);
    const fileName = path.basename(outputPath);
    const summary = parseSummaryFromStdout(stdout, fileName);
    const historyFiles = uploadedMonths.flatMap((month) => {
      const key = monthSlotKey(month);
      const sourceFile = formData.get(key);
      const sourcePath = uploadPaths[key];
      if (!sourcePath || !isUploadedFile(sourceFile)) return [];
      return [
        {
          key,
          label: `${String(month).padStart(2, "0")}月部门决算`,
          originalName: sourceFile.name,
          path: sourcePath,
          month
        }
      ];
    });
    const history = await saveStageTwoHistory({
      year,
      endMonth,
      files: historyFiles,
      output: { key: "deptByMonthResult", label: "部门分月汇总结果", originalName: fileName, path: outputPath }
    });

    return createWorkbookResponse(output, fileName, {
      ...createEncodedJsonHeaders("X-Validation-Summary", summary),
      "X-History-Record": encodeURIComponent(JSON.stringify({ id: history.id, title: history.title }))
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError(simplifyPythonError(message));
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
