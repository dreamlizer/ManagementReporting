# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json
from typing import Dict, List, Tuple

import pandas as pd

from rule_constants import (
    REVENUE_BUSINESS_GROUPS,
    REVENUE_SOURCE_SHEETS,
    canonical_revenue_sheet_name,
    normalize_revenue_biz_type,
)
from revenue_structure import (
    RevenueStructureError,
    detect_revenue_columns,
    is_revenue_total_row,
    revenue_publish_for_month,
    revenue_ratio_for_month,
    revenue_values_from_row,
    row_text_at,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Revenue-only preview summary from uploaded revenue workbook.")
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--month", type=int, required=True)
    parser.add_argument("--revenue", required=True)
    parser.add_argument("--summary-json", action="store_true")
    return parser.parse_args()


def revenue_raw_by_biz(month: int, revenue_file: str) -> Dict[Tuple[str, str], Dict[str, float]]:
    xls = pd.ExcelFile(revenue_file)
    result: Dict[Tuple[str, str], Dict[str, float]] = {}
    processed_sheets = 0
    detail_rows = 0
    structure_errors: List[str] = []

    for raw_sheet in xls.sheet_names:
        sheet = canonical_revenue_sheet_name(raw_sheet)
        if sheet not in REVENUE_SOURCE_SHEETS:
            continue

        df = pd.read_excel(xls, sheet_name=raw_sheet, header=None)
        try:
            columns = detect_revenue_columns(df, sheet)
        except RevenueStructureError as exc:
            structure_errors.append(f"{raw_sheet}: {exc}")
            continue
        processed_sheets += 1

        for r in range(columns.header_row + 1, len(df)):
            row = df.iloc[r]
            contract_no = row_text_at(row, columns.contract_col)
            if is_revenue_total_row(row, columns):
                break
            if not contract_no:
                continue

            raw_biz = row_text_at(row, columns.biz_col)
            biz = normalize_revenue_biz_type(sheet, raw_biz)
            if not biz:
                continue
            detail_rows += 1

            values = revenue_values_from_row(row, columns)
            rev_month = revenue_publish_for_month(values, month)
            if month >= 4:
                c1, c2, c3 = values["cost1"], values["cost2"], values["cost3"]
            else:
                ratio = revenue_ratio_for_month(values, month)
                c1, c2, c3 = values["cost1"] * ratio, values["cost2"] * ratio, values["cost3"] * ratio

            key = (sheet, biz)
            bucket = result.get(key, {"publish": 0.0, "cost": 0.0})
            bucket["publish"] += rev_month
            bucket["cost"] += (c1 + c2 + c3)
            result[key] = bucket

    if not processed_sheets:
        detail = "；".join(structure_errors[:4]) if structure_errors else "没有找到可识别的发布额业务工作表"
        raise RuntimeError(f"发布额成本明细无法读取：{detail}。请确认上传的是原始发布额成本明细，且保留“合同号、级别、发布额、成本、返点”等关键表头。")
    if structure_errors:
        detail = "；".join(structure_errors[:4])
        raise RuntimeError(f"发布额成本明细结构不完整：{detail}。请检查对应工作表后再重试。")
    if detail_rows == 0:
        raise RuntimeError("发布额成本明细没有读取到有效合同明细。请确认文件未被删改到只剩汇总行，且业务级别列仍有内容。")

    return result


def revenue_bottom_publish_total(month: int, revenue_file: str) -> float:
    xls = pd.ExcelFile(revenue_file)
    total = 0.0
    processed_sheets = 0

    for raw_sheet in xls.sheet_names:
        sheet = canonical_revenue_sheet_name(raw_sheet)
        if sheet not in REVENUE_SOURCE_SHEETS:
            continue
        df = pd.read_excel(xls, sheet_name=raw_sheet, header=None)
        try:
            columns = detect_revenue_columns(df, sheet)
        except RevenueStructureError:
            continue
        processed_sheets += 1
        for r in range(columns.header_row + 1, len(df)):
            row = df.iloc[r]
            if not is_revenue_total_row(row, columns):
                continue
            values = revenue_values_from_row(row, columns)
            month_value = revenue_publish_for_month(values, month)
            if values["rev_total"] == 0 and month_value == 0:
                continue
            total += month_value
            break

    if not processed_sheets:
        raise RuntimeError("发布额成本明细无法读取：没有找到可识别的业务工作表或关键表头。")
    return total


def build_revenue_panels(year: int, month: int, revenue_file: str) -> Tuple[List[Dict[str, float | str]], Dict[str, float | str]]:
    _ = year
    raw = revenue_raw_by_biz(month, revenue_file)

    panels: List[Dict[str, float | str]] = []
    for spec in REVENUE_BUSINESS_GROUPS:
        source_publish = 0.0
        source_cost = 0.0
        for sheet, biz in spec["pairs"]:
            item = raw.get((sheet, biz), {"publish": 0.0, "cost": 0.0})
            source_publish += float(item["publish"])
            source_cost += float(item["cost"])
        panels.append(
            {
                "name": str(spec["name"]),
                "sourcePublish": source_publish,
                "sourceCost": source_cost,
                "targetPublish": source_publish,
                "targetCost": source_cost,
            }
        )

    source_publish_total = sum(float(item["sourcePublish"]) for item in panels)
    source_cost_total = sum(float(item["sourceCost"]) for item in panels)
    source_publish_bottom_total = revenue_bottom_publish_total(month, revenue_file)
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
        print("SUMMARY_JSON:" + json.dumps(summary, ensure_ascii=True))
    else:
        print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
