import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  ENTITY_MAPPING_MISSING_ERROR,
  firstExisting,
  getEntityMappingPath,
  getProjectPaths,
  isUploadedFile,
  missingRequiredPaths,
  normalizeFileName,
  runPythonScript,
  saveUpload
} from "../_shared/execution";
import { cleanupTempDir, createEncodedJsonHeaders, createTempWorkDir, createWorkbookResponse, jsonError, parseYearMonth } from "../_shared/http";
import { saveStageOneHistory } from "../_shared/history-store";
import { arrayOrEmpty, parseSummaryPayload, simplifyPythonMessage } from "../_shared/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type ValidationRow = {
  metric: string;
  source: string;
  target: string;
  diff: string;
  status: "pass" | "warn" | "pending";
};

type ValidationSummary = {
  generatedFile: string;
  generatedAt: string;
  rows: ValidationRow[];
  notes: string[];
  revenuePanels?: Array<{
    name: string;
    sourcePublish: number;
    sourceCost: number;
    targetPublish: number;
    targetCost: number;
  }>;
  revenueTotalCheck?: {
    sourcePublish: number;
    sourceCost: number;
    targetPublish: number;
    targetCost: number;
    diffPublish: number;
    diffCost: number;
    status: "pass" | "warn" | "pending";
  };
  u8ControlCheck?: {
    sourceControlTotal: number;
    sourceMappedTotal: number;
    sourceMappedFinanceTotal: number;
    operatingPickTotal: number;
    operatingNonPickTotal: number;
    nonOperatingPickTotal: number;
    nonOperatingNonPickTotal: number;
    bucketTotal: number;
    targetOperatingPickTotal: number;
    targetOperatingNonPickTotal: number;
    targetNonOperatingPickTotal: number;
    targetNonOperatingNonPickTotal: number;
    targetBucketTotal: number;
    targetWrittenTotal: number;
    diffOperatingPick: number;
    diffOperatingNonPick: number;
    diffNonOperatingPick: number;
    diffNonOperatingNonPick: number;
    diffBucketTotal: number;
    diffControlVsMapped: number;
    diffMappedVsTarget: number;
    diffControlVsTarget: number;
    status: "pass" | "warn" | "pending";
    sheetRows: Array<{
      sheet: string;
      controlTotal: number;
      operatingPick: number;
      operatingNonPick: number;
      nonOperatingPick: number;
      nonOperatingNonPick: number;
      totalCheck: number;
      diff: number;
      status: "pass" | "warn" | "pending";
    }>;
  };
};

const DIR_TEMPLATES = "templates";
const FILE_TEMPLATE_CANDIDATES = [
  "\u51b3\u7b97\u6a21\u677f-\u90e8\u95e8\u660e\u7ec6.xlsx",
  "\u51b3\u7b97\u6a21\u7248-\u90e8\u95e8\u660e\u7ec6.xlsx"
];
const FILE_ACCOUNT = "\u79d1\u76ee\u5bf9\u5e94.xlsx";

function normalizeSummaryPayload(payload: Partial<ValidationSummary> | null, fileName: string): ValidationSummary {
  return {
    generatedFile: typeof payload?.generatedFile === "string" && payload.generatedFile ? payload.generatedFile : fileName,
    generatedAt: typeof payload?.generatedAt === "string" && payload.generatedAt ? payload.generatedAt : new Date().toISOString(),
    notes: Array.isArray(payload?.notes) ? payload.notes : [],
    rows: arrayOrEmpty<ValidationRow>(payload?.rows),
    revenuePanels: arrayOrEmpty<NonNullable<ValidationSummary["revenuePanels"]>[number]>(payload?.revenuePanels),
    revenueTotalCheck: payload?.revenueTotalCheck,
    u8ControlCheck: payload?.u8ControlCheck
  };
}

async function readGeneratedSummary(summaryPath: string, stdout: string, fileName: string): Promise<ValidationSummary> {
  try {
    const raw = await fs.readFile(summaryPath, "utf8");
    return normalizeSummaryPayload(JSON.parse(raw) as Partial<ValidationSummary>, fileName);
  } catch {
    const stdoutPayload = parseSummaryPayload<Partial<ValidationSummary>>(stdout);
    if (stdoutPayload) {
      return normalizeSummaryPayload(stdoutPayload, fileName);
    }

    return normalizeSummaryPayload(null, fileName);
  }
}


export async function POST(req: Request) {
  const tmpDir = await createTempWorkDir("dept-monthly");

  try {
    const formData = await req.formData();
    const responseMode = String(formData.get("responseMode") ?? "");
    const period = parseYearMonth(formData);
    if (!period.ok) return period.response;
    const { year, month } = period.value;
    const revenue = formData.get("revenue");
    const u8 = formData.get("u8");
    const payroll = formData.get("payroll");

    if (!isUploadedFile(revenue) || !isUploadedFile(u8) || !isUploadedFile(payroll)) {
      return jsonError("Please upload all 3 required files.", 400);
    }

    const revenuePath = path.join(tmpDir, normalizeFileName(revenue.name || "revenue.xlsx"));
    const u8Path = path.join(tmpDir, normalizeFileName(u8.name || "u8.xlsx"));
    const payrollPath = path.join(tmpDir, normalizeFileName(payroll.name || "payroll.xlsx"));
    const outputFileName = `${year}\u5e74${String(month).padStart(2, "0")}\u6708\u90e8\u95e8\u51b3\u7b97.xlsx`;
    const outputPath = path.join(tmpDir, outputFileName);
    const summaryPath = path.join(tmpDir, "validation-summary.json");
    await saveUpload(revenue, revenuePath);
    await saveUpload(u8, u8Path);
    await saveUpload(payroll, payrollPath);

    const { projectRoot, scriptsDir } = getProjectPaths();
    const builderScript = path.join(scriptsDir, "build_dept_monthly_from_files.py");

    const templateCandidates = FILE_TEMPLATE_CANDIDATES.map((name) => path.join(projectRoot, DIR_TEMPLATES, name));
    const templatePath = (await firstExisting(templateCandidates)) || templateCandidates[0];
    const accountMappingPath = path.join(projectRoot, DIR_TEMPLATES, FILE_ACCOUNT);
    const entityMappingPath = getEntityMappingPath(projectRoot);

    const requiredPaths = [
      { label: "builder script", value: builderScript },
      { label: "template workbook", value: templatePath },
      { label: "account mapping", value: accountMappingPath },
      { label: "entity mapping", value: entityMappingPath }
    ];
    const missing = await missingRequiredPaths(requiredPaths);
    if (missing.length) {
      if (missing.includes("entity mapping")) return jsonError(ENTITY_MAPPING_MISSING_ERROR);
      return jsonError(`Missing required files: ${missing.join(", ")}`);
    }

    const scriptArgs = [
      "--year",
      String(year),
      "--month",
      String(month),
      "--revenue",
      revenuePath,
      "--u8",
      u8Path,
      "--payroll",
      payrollPath,
      "--template",
      templatePath,
      "--account-mapping",
      accountMappingPath,
      "--entity-mapping",
      entityMappingPath,
      "--output",
      outputPath,
      "--summary-json",
      "--summary-output",
      summaryPath
    ];

    const stdout = await runPythonScript(builderScript, scriptArgs, scriptsDir);

    const output = await fs.readFile(outputPath);
    const fileName = outputFileName;
    const summary = await readGeneratedSummary(summaryPath, stdout, fileName);
    const history = await saveStageOneHistory({
      year,
      month,
      files: [
        { key: "revenue", label: "发布额成本明细", originalName: revenue.name, path: revenuePath },
        { key: "u8", label: "U8运营费用", originalName: u8.name, path: u8Path },
        { key: "payroll", label: "法人表", originalName: payroll.name, path: payrollPath }
      ],
      output: { key: "monthlyResult", label: "部门决算结果", originalName: outputFileName, path: outputPath }
    });
    const historyRecord = { id: history.id, title: history.title };

    if (responseMode === "json") {
      return NextResponse.json({
        fileName,
        workbookBase64: Buffer.from(output).toString("base64"),
        summary,
        historyRecord
      });
    }

    return createWorkbookResponse(output, fileName, {
      ...createEncodedJsonHeaders("X-Validation-Summary", summary),
      "X-History-Record": encodeURIComponent(JSON.stringify(historyRecord))
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("No module named 'yaml'") || message.includes('No module named "yaml"')) {
      return jsonError(
        "当前三文件完整生成依赖 Python 包 PyYAML，但本机当前解释器缺少该依赖。你可以先只上传“发布额成本明细”做单文件收入预校；完整生成请切换到已安装 PyYAML 的 Python（或设置 PYTHON_BIN 指向该解释器）。"
      );
    }
    return jsonError(`Generation failed: ${simplifyPythonMessage(message, {
      badWorkbookMessage: "上传的文件不是有效的 Excel 工作簿。请确认拖入的是已保存完成的正式 Excel 文件，而不是空文件、临时文件或错误格式文件。"
    })}`);
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
