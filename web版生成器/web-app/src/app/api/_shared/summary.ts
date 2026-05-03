import { promises as fs } from "node:fs";
import { parseSummaryJson } from "./execution";

export const SUMMARY_PARSE_FALLBACK_NOTE = "文件已生成，但没有读到核对摘要。请先检查导出的 Excel；如果结果正常，可以继续使用。";

export type GeneratedSummaryBase = {
  generatedFile: string;
  generatedAt: string;
  notes: string[];
};

type CheckStatus = "pass" | "warn" | "pending";

export type StageOneValidationRow = {
  metric: string;
  source: string;
  target: string;
  diff: string;
  status: CheckStatus;
};

export type StageOneValidationSummary = {
  generatedFile: string;
  generatedAt: string;
  rows: StageOneValidationRow[];
  notes: string[];
  revenuePanels?: Array<{
    name: string;
    sourcePublish: number;
    sourceCost: number;
    targetPublish: number;
    targetCost: number;
  }>;
  revenueTotalCheck?: Record<string, unknown>;
  u8ControlCheck?: Record<string, unknown>;
  payrollHeadcount?: Record<string, unknown>;
};

type GeneratedSummaryPayload = {
  generatedFile?: unknown;
  generatedAt?: unknown;
  notes?: unknown;
};

export function arrayOrEmpty<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function parseGeneratedSummary<TPayload extends GeneratedSummaryPayload, TResult>(
  stdout: string,
  fileName: string,
  normalize: (payload: TPayload | null, base: GeneratedSummaryBase) => TResult
): TResult {
  const payload = parseSummaryJson<TPayload>(stdout);
  const base = buildGeneratedSummaryBase(payload, fileName);
  return normalize(payload, base);
}

export function parseSummaryPayload<T>(stdout: string): T | null {
  return parseSummaryJson<T>(stdout);
}

export function normalizeStageOneSummaryPayload(
  payload: Partial<StageOneValidationSummary> | null,
  fileName: string
): StageOneValidationSummary {
  return {
    generatedFile: typeof payload?.generatedFile === "string" && payload.generatedFile ? payload.generatedFile : fileName,
    generatedAt: typeof payload?.generatedAt === "string" && payload.generatedAt ? payload.generatedAt : new Date().toISOString(),
    notes: Array.isArray(payload?.notes) ? payload.notes : [],
    rows: arrayOrEmpty<StageOneValidationRow>(payload?.rows),
    revenuePanels: arrayOrEmpty<NonNullable<StageOneValidationSummary["revenuePanels"]>[number]>(payload?.revenuePanels),
    revenueTotalCheck: payload?.revenueTotalCheck,
    u8ControlCheck: payload?.u8ControlCheck,
    payrollHeadcount: payload?.payrollHeadcount
  };
}

export function parseStageOneSummaryFromStdout(stdout: string, fileName: string): StageOneValidationSummary {
  return parseGeneratedSummary<Partial<StageOneValidationSummary>, StageOneValidationSummary>(stdout, fileName, (payload) =>
    normalizeStageOneSummaryPayload(payload, fileName)
  );
}

export async function readStageOneGeneratedSummary(
  summaryPath: string,
  stdout: string,
  fileName: string
): Promise<StageOneValidationSummary> {
  try {
    const raw = await fs.readFile(summaryPath, "utf8");
    return normalizeStageOneSummaryPayload(JSON.parse(raw) as Partial<StageOneValidationSummary>, fileName);
  } catch {
    return parseStageOneSummaryFromStdout(stdout, fileName);
  }
}

export function simplifyPythonMessage(
  message: string,
  options: {
    timeoutMessage?: string;
    badWorkbookMessage?: string;
  } = {}
): string {
  if (options.timeoutMessage && message.includes("Timed out after")) {
    return options.timeoutMessage;
  }

  if (options.badWorkbookMessage && (message.includes("File is not a zip file") || message.includes("BadZipFile"))) {
    return options.badWorkbookMessage;
  }

  return humanizeKnownError(message);
}

export function describeMissingRequiredFiles(missing: string[]): string {
  if (missing.length === 0) return "系统需要的模板或配置文件没有找到。请确认项目文件没有被移动后再试。";

  const labelMap: Record<string, string> = {
    "builder script": "生成脚本",
    "dashboard script": "看板脚本",
    "template workbook": "Excel 模板",
    "account mapping": "科目对应表",
    "entity mapping": "部门/法人映射表",
    "revenue source": "发布额成本明细",
    "u8 source": "U8 运营费用",
    "payroll source": "法人表"
  };
  const names = missing.map((item) => labelMap[item] ?? item).join("、");
  return `系统没有找到必要文件：${names}。请重新选择文件，或确认模板/配置文件还在项目目录里。`;
}

function cleanMessage(message: string) {
  return message.replace(/\s+/g, " ").trim();
}

function humanizeKnownError(message: string): string {
  const runtimeMatch = message.match(/RuntimeError:\s*(.+)$/ms);
  const detail = cleanMessage(runtimeMatch?.[1] ?? message);

  const missingMatch = detail.match(/Missing required files:\s*(.+)$/i);
  if (missingMatch?.[1]) {
    return describeMissingRequiredFiles(missingMatch[1].split(",").map((item) => item.trim()).filter(Boolean));
  }

  if (message.includes("Timed out after")) {
    return "处理时间太长，系统已停止本次任务。请先确认上传的是正式 Excel 文件；如果文件很大，可以先减少月份或重新保存后再试。";
  }

  if (message.includes("File is not a zip file") || message.includes("BadZipFile")) {
    return "这个文件不是有效的 Excel 工作簿。请确认不是临时文件、快捷方式或损坏文件，并重新保存为 .xlsx 后再试。";
  }

  if (/xlrd|XLRDError/i.test(message)) {
    return "当前环境读取 .xls 文件不稳定。请先用 Excel 另存为 .xlsx 后再上传。";
  }

  if (/PermissionError|EACCES|EPERM|access is denied|being used by another process/i.test(message)) {
    return "系统没有权限读取或写入这个文件。请确认文件没有被 Excel 打开占用，并放在本地普通文件夹后重试。";
  }

  if (/ENOENT|no such file or directory|cannot find the (file|path)|FileNotFoundError/i.test(message)) {
    return "系统没有找到需要的文件。请重新选择文件，或确认模板/配置文件没有被移动。";
  }

  if (message.includes("No module named 'yaml'") || message.includes('No module named "yaml"')) {
    return "当前运行环境缺少读取配置所需的组件。请使用项目配套环境启动，或安装 PyYAML 后重试。";
  }

  if (/No module named/i.test(message)) {
    return "当前运行环境缺少必要组件。请使用项目配套环境启动后再试。";
  }

  if (/JSON/i.test(message) && /summary|摘要/i.test(message)) {
    return SUMMARY_PARSE_FALLBACK_NOTE;
  }

  return detail || "处理失败。请检查上传文件是否正确后再试。";
}

function buildGeneratedSummaryBase(payload: GeneratedSummaryPayload | null, fileName: string): GeneratedSummaryBase {
  const generatedFile = typeof payload?.generatedFile === "string" && payload.generatedFile ? payload.generatedFile : fileName;
  const generatedAt = typeof payload?.generatedAt === "string" && payload.generatedAt ? payload.generatedAt : new Date().toISOString();
  const notes = Array.isArray(payload?.notes) ? (payload.notes as string[]) : payload ? [] : [SUMMARY_PARSE_FALLBACK_NOTE];

  return {
    generatedFile,
    generatedAt,
    notes
  };
}
