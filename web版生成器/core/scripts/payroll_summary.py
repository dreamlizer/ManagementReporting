# -*- coding: utf-8 -*-
from __future__ import annotations

from typing import Dict, Mapping

from rule_constants import PAYROLL_HEADCOUNT_STATUS_TO_ROW
from settlement_processor import (
    aggregate_payroll_headcount_by_target,
    payroll_totals_by_metric,
    summarize_payroll_headcount_data,
)


def payroll_source_totals(payroll_raw: Mapping[str, Mapping[str, object]]) -> Dict[str, float]:
    return payroll_totals_by_metric(payroll_raw)


def payroll_headcount_summary(payroll_raw: Mapping[str, Mapping[str, object]]) -> Dict[str, float]:
    target_data, _ = aggregate_payroll_headcount_by_target(payroll_raw)
    by_row = summarize_payroll_headcount_data(target_data)
    formal = float(by_row.get(PAYROLL_HEADCOUNT_STATUS_TO_ROW["formal"], 0.0))
    intern = float(by_row.get(PAYROLL_HEADCOUNT_STATUS_TO_ROW["intern"], 0.0))
    outsourced = float(by_row.get(PAYROLL_HEADCOUNT_STATUS_TO_ROW["outsourced"], 0.0))
    return {
        "formal": formal,
        "intern": intern,
        "outsourced": outsourced,
        "total": formal + intern + outsourced,
    }
