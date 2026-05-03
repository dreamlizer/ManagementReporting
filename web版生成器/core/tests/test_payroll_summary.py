# -*- coding: utf-8 -*-
from __future__ import annotations

import sys
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from payroll_summary import payroll_headcount_summary, payroll_source_totals  # noqa: E402
from rule_constants import (  # noqa: E402
    PAYROLL_HEADCOUNT_BY_STATUS_KEY,
    PAYROLL_KEY_BASE,
    PAYROLL_KEY_SERVICE_PAY,
)


class PayrollSummaryTest(unittest.TestCase):
    def test_headcount_summary_uses_settlement_department_mapping(self) -> None:
        payroll_raw = {
            "MCN业务部": {
                PAYROLL_KEY_BASE: 100.0,
                PAYROLL_HEADCOUNT_BY_STATUS_KEY: {"formal": 9.0},
            },
            "人力行政部": {
                PAYROLL_KEY_BASE: 50.0,
                PAYROLL_HEADCOUNT_BY_STATUS_KEY: {"formal": 2.0, "outsourced": 1.0},
            },
            "IT168网站-编辑部": {
                PAYROLL_KEY_SERVICE_PAY: 20.0,
                PAYROLL_HEADCOUNT_BY_STATUS_KEY: {"intern": 3.0},
            },
            "不在模板映射里的部门": {
                PAYROLL_KEY_BASE: 999.0,
                PAYROLL_HEADCOUNT_BY_STATUS_KEY: {"formal": 99.0},
            },
        }

        amounts = payroll_source_totals(payroll_raw)
        headcount = payroll_headcount_summary(payroll_raw)

        self.assertEqual(amounts["工资"], 170.0)
        self.assertEqual(headcount["formal"], 11.0)
        self.assertEqual(headcount["intern"], 3.0)
        self.assertEqual(headcount["outsourced"], 1.0)
        self.assertEqual(headcount["total"], 15.0)


if __name__ == "__main__":
    unittest.main()
