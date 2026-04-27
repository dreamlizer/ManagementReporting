import { promises as fs } from "node:fs";
import path from "node:path";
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
import {
  cleanupTempDir,
  createEncodedJsonHeaders,
  createTempWorkDir,
  createWorkbookResponse,
  jsonError,
  parseYearMonth
} from "../_shared/http";
import { arrayOrEmpty, parseGeneratedSummary } from "../_shared/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const DIR_TEMPLATES = "templates";
const DIR_RAW = "\u539f\u59cb\u6570\u636e";
const FILE_TEMPLATE_CANDIDATES = [
  "\u51b3\u7b97\u6a21\u677f-\u90e8\u95e8\u660e\u7ec6.xlsx",
  "\u51b3\u7b97\u6a21\u7248-\u90e8\u95e8\u660e\u7ec6.xlsx"
];
const FILE_ACCOUNT = "\u79d1\u76ee\u5bf9\u5e94.xlsx";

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
    targetWrittenTotal: number;
    diffControlVsMapped: number;
    diffMappedVsTarget: number;
    diffControlVsTarget: number;
    status: "pass" | "warn" | "pending";
    sheetRows: Array<{
      sheet: string;
      controlTotal: number;
      mappedTotal: number;
      diff: number;
      status: "pass" | "warn" | "pending";
    }>;
  };
};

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

function parseSummaryFromStdout(stdout: string, fileName: string): ValidationSummary {
  return parseGeneratedSummary<Partial<ValidationSummary>, ValidationSummary>(stdout, fileName, (payload) =>
    normalizeSummaryPayload(payload, fileName)
  );
}

async function readGeneratedSummary(summaryPath: string, stdout: string, fileName: string): Promise<ValidationSummary> {
  try {
    const raw = await fs.readFile(summaryPath, "utf8");
    return normalizeSummaryPayload(JSON.parse(raw) as Partial<ValidationSummary>, fileName);
  } catch {
    return parseSummaryFromStdout(stdout, fileName);
  }
}

async function findRawRevenue(rawDir: string): Promise<string> {
  const entries = await fs.readdir(rawDir, { withFileTypes: true });
  const candidates = entries
    .filter((e) => e.isFile() && /发布额/i.test(e.name) && /\.(xls|xlsx)$/i.test(e.name))
    .map((e) => path.join(rawDir, e.name));
  return firstExisting(candidates);
}

async function findRawU8(rawDir: string, month: number): Promise<string> {
  const entries = await fs.readdir(rawDir, { withFileTypes: true });
  const monthToken = `${month}月`;
  const candidates = entries
    .filter(
      (e) =>
        e.isFile() &&
        /U8运营费用/i.test(e.name) &&
        e.name.includes(monthToken) &&
        /\.(xls|xlsx)$/i.test(e.name) &&
        !e.name.startsWith("~$")
    )
    .map((e) => path.join(rawDir, e.name));
  return firstExisting(candidates);
}

async function findRawPayroll(rawDir: string, month: number): Promise<string> {
  const entries = await fs.readdir(rawDir, { withFileTypes: true });
  const monthToken = `${month}月`;
  const candidates = entries
    .filter(
      (e) =>
        e.isFile() &&
        /法人表/i.test(e.name) &&
        /个税/i.test(e.name) &&
        e.name.includes(monthToken) &&
        /\.(xls|xlsx)$/i.test(e.name) &&
        !e.name.startsWith("~$")
    )
    .map((e) => path.join(rawDir, e.name));
  return firstExisting(candidates);
}

export async function POST(req: Request) {
  const tmpDir = await createTempWorkDir("export");

  try {
    const formData = await req.formData();
    const period = parseYearMonth(formData);
    if (!period.ok) return period.response;
    const { year, month } = period.value;

    const { projectRoot, workspaceRoot, scriptsDir } = getProjectPaths();
    const rawDir = path.join(workspaceRoot, DIR_RAW);
    const builderScript = path.join(scriptsDir, "build_dept_monthly_from_files.py");
    const outputFileName = `${year}\u5e74${String(month).padStart(2, "0")}\u6708\u90e8\u95e8\u51b3\u7b97.xlsx`;
    const outputPath = path.join(tmpDir, outputFileName);
    const summaryPath = path.join(tmpDir, "validation-summary.json");

    const templateCandidates = FILE_TEMPLATE_CANDIDATES.map((name) => path.join(projectRoot, DIR_TEMPLATES, name));
    const templatePath = await firstExisting(templateCandidates);
    const accountMappingPath = path.join(projectRoot, DIR_TEMPLATES, FILE_ACCOUNT);
    const entityMappingPath = getEntityMappingPath(projectRoot);

    const revenueUpload = formData.get("revenue");
    const u8Upload = formData.get("u8");
    const payrollUpload = formData.get("payroll");

    const revenueUploadPath =
      isUploadedFile(revenueUpload) ? path.join(tmpDir, normalizeFileName(revenueUpload.name || "revenue.xlsx")) : "";
    const u8UploadPath = isUploadedFile(u8Upload) ? path.join(tmpDir, normalizeFileName(u8Upload.name || "u8.xlsx")) : "";
    const payrollUploadPath =
      isUploadedFile(payrollUpload) ? path.join(tmpDir, normalizeFileName(payrollUpload.name || "payroll.xlsx")) : "";

    if (isUploadedFile(revenueUpload)) await saveUpload(revenueUpload, revenueUploadPath);
    if (isUploadedFile(u8Upload)) await saveUpload(u8Upload, u8UploadPath);
    if (isUploadedFile(payrollUpload)) await saveUpload(payrollUpload, payrollUploadPath);

    const revenuePath = revenueUploadPath || (await findRawRevenue(rawDir));
    const u8Path = u8UploadPath || (await findRawU8(rawDir, month));
    const payrollPath = payrollUploadPath || (await findRawPayroll(rawDir, month));

    const requiredPaths = [
      { label: "builder script", value: builderScript },
      { label: "template workbook", value: templatePath },
      { label: "account mapping", value: accountMappingPath },
      { label: "entity mapping", value: entityMappingPath },
      { label: "revenue source", value: revenuePath },
      { label: "u8 source", value: u8Path },
      { label: "payroll source", value: payrollPath }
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
    return createWorkbookResponse(output, fileName, createEncodedJsonHeaders("X-Validation-Summary", summary));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError(`Export failed: ${message}`);
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
