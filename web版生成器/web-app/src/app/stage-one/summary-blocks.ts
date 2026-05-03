import type { ValidationSummary } from "./types";

export type StageOneSummaryRequirements = {
  revenue: boolean;
  u8: boolean;
  payroll: boolean;
};

export function hasRevenueSummary(summary: ValidationSummary): boolean {
  return (summary.revenuePanels?.length ?? 0) === 4 && Boolean(summary.revenueTotalCheck);
}

export function hasU8Summary(summary: ValidationSummary): boolean {
  return Boolean(summary.u8ControlCheck) && (summary.u8ControlCheck?.sheetRows.length ?? 0) > 0;
}

export function isPayrollSummaryRow(row: { metric: string }): boolean {
  const metric = row.metric.toLowerCase();
  return row.metric.includes("法人表") || metric.includes("payroll");
}

export function hasPayrollSummary(summary: ValidationSummary): boolean {
  return summary.rows.filter(isPayrollSummaryRow).length >= 5;
}

export function missingStageOneSummaryBlocks(
  summary: ValidationSummary,
  requirements: StageOneSummaryRequirements
): StageOneSummaryRequirements {
  return {
    revenue: requirements.revenue && !hasRevenueSummary(summary),
    u8: requirements.u8 && !hasU8Summary(summary),
    payroll: requirements.payroll && !hasPayrollSummary(summary)
  };
}

export function hasMissingStageOneSummaryBlock(missing: StageOneSummaryRequirements): boolean {
  return missing.revenue || missing.u8 || missing.payroll;
}

export function mergeStageOneSummaryBlocks(base: ValidationSummary, fallback: ValidationSummary): ValidationSummary {
  const merged: ValidationSummary = {
    ...base,
    rows: [...base.rows],
    notes: [...base.notes]
  };

  if (!hasRevenueSummary(merged) && hasRevenueSummary(fallback)) {
    merged.revenuePanels = fallback.revenuePanels;
    merged.revenueTotalCheck = fallback.revenueTotalCheck;
  }

  if (!hasU8Summary(merged) && hasU8Summary(fallback)) {
    merged.u8ControlCheck = fallback.u8ControlCheck;
  }

  if (!hasPayrollSummary(merged) && hasPayrollSummary(fallback)) {
    const existingMetrics = new Set(merged.rows.map((row) => row.metric));
    merged.rows.push(...fallback.rows.filter((row) => isPayrollSummaryRow(row) && !existingMetrics.has(row.metric)));
  }

  if (!merged.payrollHeadcount && fallback.payrollHeadcount) {
    merged.payrollHeadcount = fallback.payrollHeadcount;
  }

  for (const note of fallback.notes) {
    if (note && !merged.notes.includes(note)) merged.notes.push(note);
  }

  return merged;
}
