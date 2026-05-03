# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json
from typing import Dict, List, Tuple

from data_loader import load_revenue_detail
from revenue_structure import (
    revenue_bottom_publish_from_detail,
    revenue_group_source_panels,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Revenue-only preview summary from uploaded revenue workbook.")
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--month", type=int, required=True)
    parser.add_argument("--revenue", required=True)
    parser.add_argument("--summary-json", action="store_true")
    return parser.parse_args()


def build_revenue_panels(year: int, month: int, revenue_file: str) -> Tuple[List[Dict[str, float | str]], Dict[str, float | str]]:
    raw = load_revenue_detail(year=year, month=month, revenue_file=revenue_file)

    panels: List[Dict[str, float | str]] = []
    for item in revenue_group_source_panels(raw, month):
        source_publish = float(item["sourcePublish"])
        source_cost = float(item["sourceCost"])
        panels.append(
            {
                "name": str(item["name"]),
                "sourcePublish": source_publish,
                "sourceCost": source_cost,
                "targetPublish": source_publish,
                "targetCost": source_cost,
            }
        )

    source_publish_total = sum(float(item["sourcePublish"]) for item in panels)
    source_cost_total = sum(float(item["sourceCost"]) for item in panels)
    source_publish_bottom_total = revenue_bottom_publish_from_detail(raw, month)
    total_check = {
        "sourcePublish": source_publish_bottom_total,
        "sourceCost": source_cost_total,
        "targetPublish": source_publish_total,
        "targetCost": source_cost_total,
        "diffPublish": source_publish_total - source_publish_bottom_total,
        "diffCost": 0.0,
        "status": "pass" if abs(source_publish_total - source_publish_bottom_total) <= 0.01 else "warn",
    }
    return panels, total_check


def main() -> None:
    args = parse_args()
    panels, total_check = build_revenue_panels(args.year, args.month, args.revenue)
    summary = {
        "generatedFile": "",
        "generatedAt": "",
        "rows": [],
        "notes": ["\u5f53\u524d\u4e3a\u5355\u6587\u4ef6\u9884\u6821\u6a21\u5f0f\uff0c\u4ec5\u6821\u9a8c\u6536\u5165/\u6210\u672c\u5206\u680f\uff0c\u4e0d\u751f\u6210\u90e8\u95e8\u660e\u7ec6Excel\u3002"],
        "revenuePanels": panels,
        "revenueTotalCheck": total_check,
    }
    if args.summary_json:
        print("SUMMARY_JSON:" + json.dumps(summary, ensure_ascii=True, allow_nan=False))
    else:
        print(json.dumps(summary, ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
