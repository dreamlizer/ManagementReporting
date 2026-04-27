import { parseSummaryJson } from "./execution";

export const SUMMARY_PARSE_FALLBACK_NOTE = "Generation finished, but summary json was not found or could not be parsed.";

export type GeneratedSummaryBase = {
  generatedFile: string;
  generatedAt: string;
  notes: string[];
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

export function simplifyPythonMessage(
  message: string,
  options: {
    timeoutMessage?: string;
    badWorkbookMessage?: string;
  } = {}
): string {
  const runtimeMatch = message.match(/RuntimeError:\s*(.+)$/ms);
  if (runtimeMatch?.[1]) {
    return runtimeMatch[1].trim();
  }

  if (options.timeoutMessage && message.includes("Timed out after")) {
    return options.timeoutMessage;
  }

  if (options.badWorkbookMessage && (message.includes("File is not a zip file") || message.includes("BadZipFile"))) {
    return options.badWorkbookMessage;
  }

  return message.replace(/\s+/g, " ").trim();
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
