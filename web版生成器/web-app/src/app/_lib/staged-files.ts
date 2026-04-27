import type { MonthNumber } from "./months";
import type { CachedDownloadPayload } from "./download-payload";

export type StageOneFileKey = "revenue" | "u8" | "payroll";
export type QuarterMonth = MonthNumber;

export type StageOneDraft = {
  year: string;
  month: string;
  files: Partial<Record<StageOneFileKey, File>>;
  parsed?: StageOneParsedState;
};

export type StageTwoDraft = {
  year: string;
  month: QuarterMonth;
  files: Partial<Record<QuarterMonth, File>>;
  parsed?: StageTwoParsedState;
};

export type ParsedStageState = {
  signature: string;
  parsedAt: string;
};

export type StageOneParsedState = ParsedStageState & {
  statusMessage?: string;
  summary?: unknown;
  output?: CachedDownloadPayload;
};

export type StageTwoParsedState = ParsedStageState & {
  statusMessage?: string;
  summary?: unknown;
  output?: CachedDownloadPayload;
  accumulatedOverview?: unknown;
  accumulatedOutput?: CachedDownloadPayload;
  dashboardHistoryId?: string;
  dashboardStatus?: "pending" | "ready" | "error";
};

let stageOneDraft: StageOneDraft | null = null;
let stageTwoDraft: StageTwoDraft | null = null;

function fileToken(file: File | undefined) {
  if (!file) return "";
  return [file.name, file.size, file.lastModified].join(":");
}

export function stageOneDraftSignature(payload: Pick<StageOneDraft, "year" | "month" | "files">) {
  return [
    "stage1",
    payload.year,
    payload.month,
    fileToken(payload.files.revenue),
    fileToken(payload.files.u8),
    fileToken(payload.files.payroll)
  ].join("|");
}

export function stageTwoDraftSignature(payload: Pick<StageTwoDraft, "year" | "month" | "files">) {
  const filePart = Object.keys(payload.files)
    .map(Number)
    .sort((left, right) => left - right)
    .map((month) => `${month}:${fileToken(payload.files[month as QuarterMonth])}`)
    .join("|");
  return ["stage2", payload.year, payload.month, filePart].join("|");
}

export function stashStageOneDraft(payload: StageOneDraft) {
  const signature = stageOneDraftSignature(payload);
  const parsed =
    payload.parsed?.signature === signature
      ? payload.parsed
      : stageOneDraft?.parsed?.signature === signature
        ? stageOneDraft.parsed
        : undefined;
  stageOneDraft = { ...payload, parsed };
}

export function peekStageOneDraft() {
  return stageOneDraft;
}

export function consumeStageOneDraft() {
  const payload = stageOneDraft;
  stageOneDraft = null;
  return payload;
}

export function stashStageTwoDraft(payload: StageTwoDraft) {
  const signature = stageTwoDraftSignature(payload);
  const parsed =
    payload.parsed?.signature === signature
      ? payload.parsed
      : stageTwoDraft?.parsed?.signature === signature
        ? stageTwoDraft.parsed
        : undefined;
  stageTwoDraft = { ...payload, parsed };
}

export function peekStageTwoDraft() {
  return stageTwoDraft;
}

export function consumeStageTwoDraft() {
  const payload = stageTwoDraft;
  stageTwoDraft = null;
  return payload;
}
