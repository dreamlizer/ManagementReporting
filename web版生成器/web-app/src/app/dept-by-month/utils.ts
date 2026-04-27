"use client";

import { isStageTwoMonthlyExcel } from "../_lib/file-rules";
import {
  ALL_MONTHS,
  monthLabel as formatMonthLabel,
  parseMonthNumber
} from "../_lib/months";
import type { AccumulatedOverview, MonthCheck, MonthFiles, OverviewCard, QuarterMonth, ResultState, SheetCheck } from "./types";

const REQUEST_TIMEOUT_MS = 90_000;
const QUARTER_MONTHS: QuarterMonth[] = [...ALL_MONTHS];
const SHEET_DISPLAY_ORDER = ["泡泡玛特", "IT168", "流量事业部", "平台营销", "MCN业务部", "科技合计", "UX", "ITPUB", "职能部门", "公司层面", "集团"] as const;
const SHEET_DISPLAY_INDEX = new Map<string, number>(SHEET_DISPLAY_ORDER.map((name, index) => [name, index]));

export function parseQuarterMonth(value: string | null): QuarterMonth | null {
  return parseMonthNumber(value);
}

export function isExcel(file: File) {
  return isStageTwoMonthlyExcel(file);
}

export function middleEllipsis(text: string, maxLength = 34): string {
  if (!text || text.length <= maxLength) return text;
  const keep = Math.max(4, Math.floor((maxLength - 3) / 2));
  return `${text.slice(0, keep)}...${text.slice(text.length - keep)}`;
}

export function monthLabel(month: QuarterMonth) {
  return formatMonthLabel(month);
}

export function fmtNum(value: number) {
  if (!Number.isFinite(value)) return "待生成";
  if (Math.abs(value) < 0.005) return "-";
  const absValue = Math.abs(value).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return value < 0 ? `(${absValue})` : absValue;
}

export function fmtOverviewNum(value: number) {
  if (!Number.isFinite(value)) return "待生成";
  if (Math.abs(value) < 0.5) return "-";
  const absValue = Math.round(Math.abs(value)).toLocaleString("zh-CN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  });
  return value < 0 ? `(${absValue})` : absValue;
}

export function numberClass(value: number) {
  return value < 0 ? "negNum" : "";
}

export function statusMark(status: MonthCheck["status"] | SheetCheck["status"]) {
  if (status === "pass") return "✓";
  if (status === "warn") return "△";
  return "";
}

export function sortSheetChecks(items: SheetCheck[]) {
  return [...items].sort((a, b) => {
    const left = SHEET_DISPLAY_INDEX.get(a.targetSheet) ?? 999;
    const right = SHEET_DISPLAY_INDEX.get(b.targetSheet) ?? 999;
    return left - right;
  });
}

export function rowClassName(targetSheet: string) {
  if (targetSheet === "科技合计") return "subtotalDataRow";
  if (targetSheet === "集团") return "summaryDataRow";
  return "";
}

export function buildPendingCheck(month: QuarterMonth, file: File | undefined): MonthCheck {
  return {
    month,
    status: "pending",
    status_label: file ? "待运行" : "待上传",
    fileName: file?.name ?? "未上传",
    note: file ? `${monthLabel(month)} 文件已就位，解析时会按当前已上传月份一并处理。` : `${monthLabel(month)} 当前未上传，可在累计范围内按需补充。`,
    sheetCount: 0,
    copiedCells: 0,
    formulaCells: 0,
    mismatches: 0
  };
}

export function buildOverviewCards(
  status: ResultState,
  accumulatedOverview: AccumulatedOverview | null,
  fmt: (value: number) => string
): OverviewCard[] {
  if (status.type === "loading") {
    return [
      { label: "累计发布额", value: "解析中...", hint: "", tone: "neutral", empty: true },
      { label: "累计毛利", value: "解析中...", hint: "", tone: "neutral", empty: true },
      { label: "累计人力成本", value: "解析中...", hint: "", tone: "neutral", empty: true },
      { label: "累计净利润", value: "解析中...", hint: "", tone: "neutral", empty: true }
    ];
  }

  if (status.type !== "ok" || !accumulatedOverview) {
    return [
      { label: "累计发布额", value: "--", hint: "", tone: "neutral", empty: true },
      { label: "累计毛利", value: "--", hint: "", tone: "neutral", empty: true },
      { label: "累计人力成本", value: "--", hint: "", tone: "neutral", empty: true },
      { label: "累计净利润", value: "--", hint: "", tone: "neutral", empty: true }
    ];
  }

  const { publishAmount: publish, grossProfit: gross, laborCostSubtotal: labor, profit } = accumulatedOverview;
  const profitLabel = profit < 0 ? "累计亏损" : "累计净利润";
  const profitTone = profit < 0 ? "negative" : "positive";
  const profitValue = fmt(profit);

  return [
    { label: "累计发布额", value: fmt(publish), hint: "", tone: "neutral", empty: false },
    { label: "累计毛利", value: fmt(gross), hint: "", tone: "positive", empty: false },
    { label: "累计人力成本", value: fmt(labor), hint: "", tone: "neutral", empty: false },
    { label: profitLabel, value: profitValue, hint: "", tone: profitTone, empty: false }
  ];
}

export function keepFilesWithinRange(limitMonth: QuarterMonth, files: MonthFiles): MonthFiles {
  const next: MonthFiles = {};
  for (const month of QUARTER_MONTHS) {
    if (month <= limitMonth && files[month]) next[month] = files[month];
  }
  return next;
}

export function hasAnyUploadedFile(files: MonthFiles, currentMonth: QuarterMonth) {
  return QUARTER_MONTHS.some((month) => month <= currentMonth && Boolean(files[month]));
}

export async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit, timeoutMessage: string) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error(timeoutMessage);
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
}
