import assert from "node:assert/strict";
import test from "node:test";

import { STAGE_ONE_COPY } from "../src/app/stage-one/content";
import {
  formatHeadcountNumber,
  getPayrollHeadcount,
  normalizeValidationSummary
} from "../src/app/stage-one/utils";
import {
  hasMissingStageOneSummaryBlock,
  mergeStageOneSummaryBlocks,
  missingStageOneSummaryBlocks
} from "../src/app/stage-one/summary-blocks";
import type { ValidationRow, ValidationSummary } from "../src/app/stage-one/types";

function payrollRows(): ValidationRow[] {
  return ["提成", "工资", "裁撤成本", "社保", "奖惩基金"].map((label) => ({
    metric: `法人表-${label}`,
    source: "1.00",
    target: "1.00",
    diff: "0.00",
    status: "pass"
  }));
}

test("normalizes payroll headcount and formats the employee count", () => {
  const summary = normalizeValidationSummary({
    rows: [],
    notes: [],
    payrollHeadcount: {
      formal: "90",
      intern: 8,
      outsourced: "1"
    }
  });

  const headcount = getPayrollHeadcount(summary);

  assert.equal(headcount.formal, 90);
  assert.equal(headcount.intern, 8);
  assert.equal(headcount.outsourced, 1);
  assert.equal(headcount.total, 99);
  assert.equal(formatHeadcountNumber(headcount.total, STAGE_ONE_COPY.zh, "zh"), "99");
});

test("merges payroll fallback rows and headcount without creating a new check block", () => {
  const base: ValidationSummary = {
    rows: [],
    notes: ["正式生成摘要缺少人工成本块"]
  };
  const fallback: ValidationSummary = {
    rows: payrollRows(),
    notes: ["法人表预校完成"],
    payrollHeadcount: {
      formal: 90,
      intern: 8,
      outsourced: 1,
      total: 99
    }
  };

  const merged = mergeStageOneSummaryBlocks(base, fallback);
  const missing = missingStageOneSummaryBlocks(merged, {
    revenue: false,
    u8: false,
    payroll: true
  });

  assert.equal(merged.rows.length, 5);
  assert.equal(merged.payrollHeadcount?.total, 99);
  assert.deepEqual(merged.notes, ["正式生成摘要缺少人工成本块", "法人表预校完成"]);
  assert.equal(hasMissingStageOneSummaryBlock(missing), false);
});
