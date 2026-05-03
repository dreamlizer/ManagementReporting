import {
  isExpectedStageOneFileName,
  isStageOneSourceExcel,
  monthTokenInFileName
} from "../_lib/file-rules";
import { Locale } from "./content";
import type {
  FileKey,
  PayrollHeadcountSummary,
  RevenuePanel,
  RevenueTotalCheck,
  StageOneText,
  U8ControlCheck,
  ValidationRow,
  ValidationSummary
} from "./types";

type CheckStatus = "pass" | "warn" | "pending";
type LooseRecord = Record<string, unknown>;

function asRecord(value: unknown): LooseRecord {
  return value && typeof value === "object" ? (value as LooseRecord) : {};
}

function asFiniteNumber(value: unknown): number {
  const numericValue = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numericValue) ? numericValue : NaN;
}

function firstFiniteNumber(...values: unknown[]): number {
  for (const value of values) {
    const numericValue = asFiniteNumber(value);
    if (Number.isFinite(numericValue)) return numericValue;
  }
  return NaN;
}

function asText(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return fallback;
  return String(value);
}

function asStatus(value: unknown): CheckStatus {
  return value === "pass" || value === "warn" || value === "pending" ? value : "pending";
}

function normalizeRows(value: unknown): ValidationRow[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const row = asRecord(item);
    return {
      metric: asText(row.metric),
      source: asText(row.source),
      target: asText(row.target ?? row.generated),
      diff: asText(row.diff),
      status: asStatus(row.status)
    };
  });
}

function normalizeRevenuePanels(value: unknown): RevenuePanel[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => {
    const panel = asRecord(item);
    return {
      name: asText(panel.name ?? panel.label),
      sourcePublish: asFiniteNumber(panel.sourcePublish ?? panel.sourceRevenue ?? panel.totalRevenue),
      sourceCost: asFiniteNumber(panel.sourceCost ?? panel.totalCost),
      targetPublish: asFiniteNumber(panel.targetPublish ?? panel.generatedPublish ?? panel.sourcePublish),
      targetCost: asFiniteNumber(panel.targetCost ?? panel.generatedCost ?? panel.sourceCost)
    };
  });
}

function normalizeRevenueTotal(value: unknown): RevenueTotalCheck | undefined {
  const total = asRecord(value);
  if (Object.keys(total).length === 0) return undefined;
  return {
    sourcePublish: asFiniteNumber(total.sourcePublish),
    sourceCost: asFiniteNumber(total.sourceCost),
    targetPublish: asFiniteNumber(total.targetPublish),
    targetCost: asFiniteNumber(total.targetCost),
    diffPublish: asFiniteNumber(total.diffPublish),
    diffCost: asFiniteNumber(total.diffCost),
    status: asStatus(total.status)
  };
}

function normalizePayrollHeadcount(value: unknown): PayrollHeadcountSummary | undefined {
  const headcount = asRecord(value);
  if (Object.keys(headcount).length === 0) return undefined;
  const formal = asFiniteNumber(headcount.formal);
  const intern = asFiniteNumber(headcount.intern);
  const outsourced = asFiniteNumber(headcount.outsourced);
  const hasAny = [formal, intern, outsourced, asFiniteNumber(headcount.total)].some(Number.isFinite);
  if (!hasAny) return undefined;
  const fallbackTotal = [formal, intern, outsourced].reduce((sum, item) => sum + (Number.isFinite(item) ? item : 0), 0);
  return {
    formal,
    intern,
    outsourced,
    total: firstFiniteNumber(headcount.total, fallbackTotal)
  };
}

function normalizeU8Control(value: unknown): U8ControlCheck | undefined {
  const check = asRecord(value);
  if (Object.keys(check).length === 0) return undefined;
  const sheetRows = Array.isArray(check.sheetRows)
    ? check.sheetRows.map((item) => {
        const row = asRecord(item);
        return {
          sheet: asText(row.sheet),
          controlTotal: asFiniteNumber(row.controlTotal),
          operatingPick: asFiniteNumber(row.operatingPick),
          operatingNonPick: asFiniteNumber(row.operatingNonPick),
          nonOperatingPick: asFiniteNumber(row.nonOperatingPick),
          nonOperatingNonPick: asFiniteNumber(row.nonOperatingNonPick),
          totalCheck: asFiniteNumber(row.totalCheck ?? row.mappedTotal),
          diff: asFiniteNumber(row.diff),
          status: asStatus(row.status)
        };
      })
    : [];
  const operatingPickTotal = asFiniteNumber(check.operatingPickTotal);
  const operatingNonPickTotal = asFiniteNumber(check.operatingNonPickTotal);
  const nonOperatingPickTotal = asFiniteNumber(check.nonOperatingPickTotal);
  const nonOperatingNonPickTotal = asFiniteNumber(check.nonOperatingNonPickTotal);
  const bucketTotal = asFiniteNumber(check.bucketTotal);
  const targetWrittenTotal = asFiniteNumber(check.targetWrittenTotal);
  const targetOperatingPickTotal = firstFiniteNumber(check.targetOperatingPickTotal, targetWrittenTotal, operatingPickTotal);
  const targetOperatingNonPickTotal = firstFiniteNumber(check.targetOperatingNonPickTotal, operatingNonPickTotal);
  const targetNonOperatingPickTotal = firstFiniteNumber(check.targetNonOperatingPickTotal, nonOperatingPickTotal);
  const targetNonOperatingNonPickTotal = firstFiniteNumber(check.targetNonOperatingNonPickTotal, nonOperatingNonPickTotal);
  const targetBucketTotal = firstFiniteNumber(check.targetBucketTotal, bucketTotal);

  return {
    sourceControlTotal: asFiniteNumber(check.sourceControlTotal),
    sourceMappedTotal: asFiniteNumber(check.sourceMappedTotal),
    sourceMappedFinanceTotal: asFiniteNumber(check.sourceMappedFinanceTotal),
    operatingPickTotal,
    operatingNonPickTotal,
    nonOperatingPickTotal,
    nonOperatingNonPickTotal,
    bucketTotal,
    targetOperatingPickTotal,
    targetOperatingNonPickTotal,
    targetNonOperatingPickTotal,
    targetNonOperatingNonPickTotal,
    targetBucketTotal,
    targetWrittenTotal,
    diffOperatingPick: firstFiniteNumber(check.diffOperatingPick, targetOperatingPickTotal - operatingPickTotal),
    diffOperatingNonPick: firstFiniteNumber(check.diffOperatingNonPick, targetOperatingNonPickTotal - operatingNonPickTotal),
    diffNonOperatingPick: firstFiniteNumber(check.diffNonOperatingPick, targetNonOperatingPickTotal - nonOperatingPickTotal),
    diffNonOperatingNonPick: firstFiniteNumber(
      check.diffNonOperatingNonPick,
      targetNonOperatingNonPickTotal - nonOperatingNonPickTotal
    ),
    diffBucketTotal: firstFiniteNumber(check.diffBucketTotal, targetBucketTotal - bucketTotal),
    diffControlVsMapped: asFiniteNumber(check.diffControlVsMapped),
    diffMappedVsTarget: asFiniteNumber(check.diffMappedVsTarget),
    diffControlVsTarget: asFiniteNumber(check.diffControlVsTarget),
    status: asStatus(check.status),
    sheetRows
  };
}

export function normalizeValidationSummary(value: unknown): ValidationSummary {
  const summary = asRecord(value);
  const generatedFile = typeof summary.generatedFile === "string" ? summary.generatedFile : undefined;
  const generatedAt = typeof summary.generatedAt === "string" ? summary.generatedAt : undefined;
  return {
    ...(generatedFile ? { generatedFile } : {}),
    ...(generatedAt ? { generatedAt } : {}),
    rows: normalizeRows(summary.rows),
    notes: Array.isArray(summary.notes) ? summary.notes.map((item) => asText(item)).filter(Boolean) : [],
    revenuePanels: normalizeRevenuePanels(summary.revenuePanels),
    revenueTotalCheck: normalizeRevenueTotal(summary.revenueTotalCheck),
    u8ControlCheck: normalizeU8Control(summary.u8ControlCheck),
    payrollHeadcount: normalizePayrollHeadcount(summary.payrollHeadcount)
  };
}

export function isExcel(file: File) {
  return isStageOneSourceExcel(file);
}

export function isExpectedFileName(key: FileKey, fileName: string): boolean {
  return isExpectedStageOneFileName(key, fileName);
}

export function monthInFileName(fileName: string, month: string): boolean {
  return monthTokenInFileName(fileName, month);
}

export function formatCellValue(value: string, locale: Locale) {
  const num = Number(value);
  if (Number.isFinite(num)) {
    return num.toLocaleString(locale === "zh" ? "zh-CN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return value;
}

export function formatSummaryNumber(value: number, text: StageOneText, locale: Locale) {
  if (!Number.isFinite(value)) return text.pending;
  return value.toLocaleString(locale === "zh" ? "zh-CN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatHeadcountNumber(value: number, text: StageOneText, locale: Locale) {
  if (!Number.isFinite(value)) return text.pending;
  return value.toLocaleString(locale === "zh" ? "zh-CN" : "en-US", { maximumFractionDigits: 1 });
}

export function statusHeadline(kind: "revenue" | "u8", statusValue: CheckStatus, text: StageOneText) {
  if (kind === "revenue") {
    if (statusValue === "pass") return text.revenueTotalPass;
    if (statusValue === "warn") return text.revenueTotalWarn;
    return text.totalCheckCol;
  }
  if (statusValue === "pass") return text.u8TotalPass;
  if (statusValue === "warn") return text.u8TotalWarn;
  return text.u8TotalCheck;
}

export function payrollHeadline(statusValue: CheckStatus, locale: Locale) {
  if (statusValue === "pass") return locale === "zh" ? "人工成本核对一致" : "Payroll checks passed";
  if (statusValue === "warn") return locale === "zh" ? "人工成本核对不一致" : "Payroll checks failed";
  return locale === "zh" ? "人工成本总核对" : "Payroll Total Check";
}

export function companyStatusMark(statusValue: CheckStatus) {
  if (statusValue === "pass") return "✓";
  if (statusValue === "warn") return "△";
  return "";
}

export function buildPayrollRows(summary: ValidationSummary, text: StageOneText, locale: Locale): ValidationRow[] {
  const payrollRows = summary.rows.filter((item) => item.metric.startsWith("法人表"));
  if (payrollRows.length > 0) return payrollRows;

  return [
    { metric: locale === "zh" ? "法人表-提成" : "Payroll-Commission", source: text.pending, target: text.pending, diff: text.pending, status: "pending" },
    { metric: locale === "zh" ? "法人表-工资" : "Payroll-Wages", source: text.pending, target: text.pending, diff: text.pending, status: "pending" },
    { metric: locale === "zh" ? "法人表-裁撤成本" : "Payroll-Layoff", source: text.pending, target: text.pending, diff: text.pending, status: "pending" },
    { metric: locale === "zh" ? "法人表-社保" : "Payroll-Social Insurance", source: text.pending, target: text.pending, diff: text.pending, status: "pending" },
    { metric: locale === "zh" ? "法人表-奖惩基金" : "Payroll-Rewards", source: text.pending, target: text.pending, diff: text.pending, status: "pending" }
  ];
}

export function getRevenuePanels(summary: ValidationSummary, locale: Locale): RevenuePanel[] {
  if (summary.revenuePanels && summary.revenuePanels.length === 4) return summary.revenuePanels;

  return [
    { name: locale === "zh" ? "泡泡网" : "Pcpop", sourcePublish: NaN, sourceCost: NaN, targetPublish: NaN, targetCost: NaN },
    { name: "IT168", sourcePublish: NaN, sourceCost: NaN, targetPublish: NaN, targetCost: NaN },
    { name: "UX", sourcePublish: NaN, sourceCost: NaN, targetPublish: NaN, targetCost: NaN },
    { name: "ITPUB", sourcePublish: NaN, sourceCost: NaN, targetPublish: NaN, targetCost: NaN }
  ];
}

export function getRevenueTotal(summary: ValidationSummary): RevenueTotalCheck {
  return (
    summary.revenueTotalCheck ?? {
      sourcePublish: NaN,
      sourceCost: NaN,
      targetPublish: NaN,
      targetCost: NaN,
      diffPublish: NaN,
      diffCost: NaN,
      status: "pending"
    }
  );
}

export function getU8Control(summary: ValidationSummary): U8ControlCheck {
  return (
    summary.u8ControlCheck ?? {
      sourceControlTotal: NaN,
      sourceMappedTotal: NaN,
      sourceMappedFinanceTotal: NaN,
      operatingPickTotal: NaN,
      operatingNonPickTotal: NaN,
      nonOperatingPickTotal: NaN,
      nonOperatingNonPickTotal: NaN,
      bucketTotal: NaN,
      targetOperatingPickTotal: NaN,
      targetOperatingNonPickTotal: NaN,
      targetNonOperatingPickTotal: NaN,
      targetNonOperatingNonPickTotal: NaN,
      targetBucketTotal: NaN,
      targetWrittenTotal: NaN,
      diffOperatingPick: NaN,
      diffOperatingNonPick: NaN,
      diffNonOperatingPick: NaN,
      diffNonOperatingNonPick: NaN,
      diffBucketTotal: NaN,
      diffControlVsMapped: NaN,
      diffMappedVsTarget: NaN,
      diffControlVsTarget: NaN,
      status: "pending",
      sheetRows: []
    }
  );
}

export function getPayrollHeadcount(summary: ValidationSummary): PayrollHeadcountSummary {
  return (
    summary.payrollHeadcount ?? {
      formal: NaN,
      intern: NaN,
      outsourced: NaN,
      total: NaN
    }
  );
}

export function payrollStatus(rows: ValidationRow[]): CheckStatus {
  if (rows.some((row) => row.status === "warn")) return "warn";
  if (rows.some((row) => row.status === "pass")) return "pass";
  return "pending";
}

export function hasRevenuePreview(revenuePanels: RevenuePanel[]) {
  return revenuePanels.some((item) => Number.isFinite(item.sourcePublish) || Number.isFinite(item.sourceCost));
}

export function hasU8Preview(u8Control: U8ControlCheck) {
  return Number.isFinite(u8Control.sourceControlTotal) || Number.isFinite(u8Control.bucketTotal) || u8Control.sheetRows.length > 0;
}

export function hasLaborPreview(rows: ValidationRow[]) {
  return rows.some((row) => row.status !== "pending");
}

export function revenueCardTotals(revenuePanels: RevenuePanel[]) {
  const hasAnyRevenueValue = revenuePanels.some((item) => Number.isFinite(item.sourcePublish) || Number.isFinite(item.sourceCost));
  return {
    publishTotal: hasAnyRevenueValue
      ? revenuePanels.reduce((sum, item) => sum + (Number.isFinite(item.sourcePublish) ? item.sourcePublish : 0), 0)
      : NaN,
    costTotal: hasAnyRevenueValue
      ? revenuePanels.reduce((sum, item) => sum + (Number.isFinite(item.sourceCost) ? item.sourceCost : 0), 0)
      : NaN
  };
}
