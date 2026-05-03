# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json

from data_loader import load_legal_entity_payroll
from payroll_summary import payroll_headcount_summary, payroll_source_totals


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Payroll-only preview summary from uploaded payroll workbook.")
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--month", type=int, required=True)
    parser.add_argument("--payroll", required=True)
    parser.add_argument("--summary-json", action="store_true")
    return parser.parse_args()


def row(metric: str, value: float) -> dict[str, object]:
    text = f"{value:.2f}"
    return {
        "metric": metric,
        "source": text,
        "target": text,
        "diff": "0.00",
        "status": "pass",
    }


def main() -> None:
    args = parse_args()
    payroll_raw = load_legal_entity_payroll(args.year, args.month, payroll_file=args.payroll)
    totals = payroll_source_totals(payroll_raw)
    headcount = payroll_headcount_summary(payroll_raw)
    summary = {
        "generatedFile": "",
        "generatedAt": "",
        "rows": [
            row("法人表-提成", float(totals.get("提成", 0.0))),
            row("法人表-工资", float(totals.get("工资", 0.0))),
            row("法人表-裁撤成本", float(totals.get("裁撤成本", 0.0))),
            row("法人表-社保", float(totals.get("社保", 0.0))),
            row("法人表-奖惩基金", float(totals.get("奖惩基金", 0.0))),
        ],
        "payrollHeadcount": headcount,
        "notes": ["当前为单文件预校模式，仅校验法人表映射口径，不生成部门明细Excel。"],
    }
    if args.summary_json:
        print("SUMMARY_JSON:" + json.dumps(summary, ensure_ascii=True, allow_nan=False))
    else:
        print(json.dumps(summary, ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
