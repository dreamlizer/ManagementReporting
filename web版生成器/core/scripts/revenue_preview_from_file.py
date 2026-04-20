# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json
from typing import Dict, List, Tuple

import pandas as pd


CN = {
    "sheet_paopao": "\u6ce1\u6ce1\u7f51",
    "contract_no": "\u5408\u540c\u53f7",
    "total": "\u5408\u8ba1",
    "subtotal": "\u5c0f\u8ba1",
    "media": "\u5a92\u4f53\u4e1a\u52a1",
    "account_ops": "\u8d26\u53f7\u4ee3\u8fd0\u8425",
    "koc_kol": "KOC/KOL\u4e1a\u52a1",
    "brand": "\u54c1\u724c",
    "self_media": "\u81ea\u5a92\u4f53",
    "traditional": "\u4f20\u7edf",
    "conference": "\u5927\u4f1a",
    "training": "\u57f9\u8bad",
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Revenue-only preview summary from uploaded revenue workbook.")
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--month", type=int, required=True)
    parser.add_argument("--revenue", required=True)
    parser.add_argument("--summary-json", action="store_true")
    return parser.parse_args()


def safe_num(value: object) -> float:
    if isinstance(value, (int, float)):
        return float(value)
    try:
        text = str(value or "").replace(",", "").strip()
        return float(text) if text else 0.0
    except Exception:
        return 0.0


def canonical_sheet_name(name: str) -> str:
    s = str(name).strip()
    su = s.upper()
    if "\u6ce1\u6ce1" in s:
        return CN["sheet_paopao"]
    if "IT168" in su:
        return "IT168"
    if "ITPUB" in su:
        return "ITPUB"
    if su == "UX" or "UX" in su:
        return "UX"
    return s


def normalize_biz(sheet: str, raw: str) -> str:
    t = str(raw or "").strip()
    if sheet in ("IT168", CN["sheet_paopao"]):
        if "\u5a92\u4f53" in t:
            return CN["media"]
        if "\u4ee3\u8fd0\u8425" in t or "\u8d26\u53f7\u4ee3\u8fd0\u8425" in t:
            return CN["account_ops"]
        if "KOC" in t.upper() or "KOL" in t.upper():
            return CN["koc_kol"]
        return t
    if sheet == "UX":
        if "\u81ea\u5a92\u4f53" in t:
            return CN["self_media"]
        return CN["brand"]
    if sheet == "ITPUB":
        if "\u4f20\u7edf" in t:
            return CN["traditional"]
        if "\u5927\u4f1a" in t:
            return CN["conference"]
        if "\u57f9\u8bad" in t or "\u95e8\u7968" in t:
            return CN["training"]
        return t
    return t


def find_detail_start_row(df: pd.DataFrame) -> int:
    for idx in range(len(df)):
        v = str(df.iloc[idx, 0]) if pd.notna(df.iloc[idx, 0]) else ""
        if v.strip() == CN["contract_no"]:
            return idx + 1
    return -1


def revenue_raw_by_biz(month: int, revenue_file: str) -> Dict[Tuple[str, str], Dict[str, float]]:
    xls = pd.ExcelFile(revenue_file)
    result: Dict[Tuple[str, str], Dict[str, float]] = {}

    for raw_sheet in xls.sheet_names:
        sheet = canonical_sheet_name(raw_sheet)
        if sheet not in (CN["sheet_paopao"], "IT168", "UX", "ITPUB"):
            continue

        df = pd.read_excel(xls, sheet_name=raw_sheet, header=None)
        start = find_detail_start_row(df)
        if start < 0:
            continue

        # 泡泡网/IT168看级别1(B=idx1), UX看级别2(C=idx2), ITPUB看级别3(D=idx3)
        biz_col = 1 if sheet in (CN["sheet_paopao"], "IT168") else (2 if sheet == "UX" else 3)
        for r in range(start, len(df)):
            a_val = str(df.iloc[r, 0]) if pd.notna(df.iloc[r, 0]) else ""
            a_val = a_val.strip()
            if a_val in (CN["total"], CN["subtotal"]):
                break
            if not a_val or a_val.lower() == "nan":
                continue

            raw_biz = str(df.iloc[r, biz_col]) if biz_col < len(df.columns) and pd.notna(df.iloc[r, biz_col]) else ""
            biz = normalize_biz(sheet, raw_biz)
            if not biz:
                continue

            rev_1 = safe_num(df.iloc[r, 12]) if 12 < len(df.columns) else 0.0  # M
            rev_2 = safe_num(df.iloc[r, 13]) if 13 < len(df.columns) else 0.0  # N
            rev_3 = safe_num(df.iloc[r, 14]) if 14 < len(df.columns) else 0.0  # O
            rev_total = safe_num(df.iloc[r, 15]) if 15 < len(df.columns) else 0.0  # P
            cost1 = safe_num(df.iloc[r, 16]) if 16 < len(df.columns) else 0.0  # Q
            cost2 = safe_num(df.iloc[r, 17]) if 17 < len(df.columns) else 0.0  # R
            cost3 = safe_num(df.iloc[r, 18]) if 18 < len(df.columns) else 0.0  # S

            if month == 1:
                rev_month = rev_1
                ratio = (rev_1 / rev_total) if rev_total > 0 else 0.0
                c1, c2, c3 = cost1 * ratio, cost2 * ratio, cost3 * ratio
            elif month == 2:
                rev_month = rev_2
                ratio = (rev_2 / rev_total) if rev_total > 0 else 0.0
                c1, c2, c3 = cost1 * ratio, cost2 * ratio, cost3 * ratio
            elif month == 3:
                rev_month = rev_3
                ratio = (rev_3 / rev_total) if rev_total > 0 else 0.0
                c1, c2, c3 = cost1 * ratio, cost2 * ratio, cost3 * ratio
            else:
                rev_month = rev_total
                c1, c2, c3 = cost1, cost2, cost3

            key = (sheet, biz)
            bucket = result.get(key, {"publish": 0.0, "cost": 0.0})
            bucket["publish"] += rev_month
            bucket["cost"] += (c1 + c2 + c3)
            result[key] = bucket

    return result


def revenue_bottom_publish_total(month: int, revenue_file: str) -> float:
    xls = pd.ExcelFile(revenue_file)
    month_col = 11 + month if month <= 3 else 15  # M/N/O or P in 0-based index
    total = 0.0

    for raw_sheet in xls.sheet_names:
        df = pd.read_excel(xls, sheet_name=raw_sheet, header=None)
        for r in range(len(df)):
            a_val = str(df.iloc[r, 0]) if pd.notna(df.iloc[r, 0]) else ""
            a_val = a_val.strip()
            if a_val not in (CN["total"], CN["subtotal"]):
                continue
            p_total = safe_num(df.iloc[r, 15]) if 15 < len(df.columns) else 0.0
            month_value = safe_num(df.iloc[r, month_col]) if month_col < len(df.columns) else 0.0
            if p_total == 0 and month_value == 0:
                continue
            total += month_value
            break

    return total


def build_revenue_panels(year: int, month: int, revenue_file: str) -> Tuple[List[Dict[str, float | str]], Dict[str, float | str]]:
    _ = year
    raw = revenue_raw_by_biz(month, revenue_file)
    panel_specs = [
        {
            "name": CN["sheet_paopao"],
            "pairs": [(CN["sheet_paopao"], CN["media"]), (CN["sheet_paopao"], CN["account_ops"]), (CN["sheet_paopao"], CN["koc_kol"])],
        },
        {"name": "IT168", "pairs": [("IT168", CN["media"]), ("IT168", CN["account_ops"]), ("IT168", CN["koc_kol"])]},
        {"name": "UX", "pairs": [("UX", CN["brand"]), ("UX", CN["self_media"])]},
        {"name": "ITPUB", "pairs": [("ITPUB", CN["traditional"]), ("ITPUB", CN["conference"]), ("ITPUB", CN["training"])]},
    ]

    panels: List[Dict[str, float | str]] = []
    for spec in panel_specs:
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

