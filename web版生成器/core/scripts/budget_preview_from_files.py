# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

import openpyxl


MONTHS = tuple(range(1, 13))
DEPARTMENTS = ("泡泡网", "IT168", "ITPUB", "UX", "SEO流量部", "平台营销")


def safe_num(value: Any) -> float:
    if isinstance(value, (int, float)) and math.isfinite(float(value)):
        return float(value)
    if value is None:
        return 0.0
    text = str(value).strip().replace(",", "")
    if not text:
        return 0.0
    try:
        return float(text)
    except ValueError:
        return 0.0


def text(value: Any) -> str:
    return str(value or "").strip()


def add_monthly_from_quarters(q1: float, q2: float, q3: float, q4: float) -> List[float]:
    return [q1 / 3.0] * 3 + [q2 / 3.0] * 3 + [q3 / 3.0] * 3 + [q4 / 3.0] * 3


def add_monthly_even(annual: float) -> List[float]:
    return [annual / 12.0 for _ in MONTHS]


def merge_detail_rows(rows: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    merged: Dict[tuple[str, str, str], Dict[str, Any]] = {}
    for item in rows:
        key = (item["department"], item["customer"], item["businessType"])
        target = merged.setdefault(
            key,
            {
                "id": "|".join(key),
                "department": item["department"],
                "customer": item["customer"],
                "businessType": item["businessType"],
                "annualRevenue": 0.0,
                "monthlyRevenue": [0.0 for _ in MONTHS],
                "source": item.get("source", ""),
            },
        )
        target["annualRevenue"] += safe_num(item.get("annualRevenue"))
        monthly = item.get("monthlyRevenue") or []
        for idx in range(12):
            target["monthlyRevenue"][idx] += safe_num(monthly[idx] if idx < len(monthly) else 0)

    return sorted(
        merged.values(),
        key=lambda row: (DEPARTMENTS.index(row["department"]) if row["department"] in DEPARTMENTS else 99, row["customer"], row["businessType"]),
    )


def row_has_total_marker(ws: openpyxl.worksheet.worksheet.Worksheet, row: int) -> bool:
    for col in range(1, 4):
        if "合计" in text(ws.cell(row=row, column=col).value):
            return True
    return False


def parse_paopao(path: Optional[str]) -> List[Dict[str, Any]]:
    if not path:
        return []
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        ws = wb["泡泡网 26预测"] if "泡泡网 26预测" in wb.sheetnames else wb.worksheets[0]
        rows: List[Dict[str, Any]] = []
        current_customer = ""
        for row in range(4, ws.max_row + 1):
            if row_has_total_marker(ws, row):
                break
            customer = text(ws.cell(row=row, column=1).value) or current_customer
            if customer:
                current_customer = customer
            business = text(ws.cell(row=row, column=2).value)
            annual = safe_num(ws.cell(row=row, column=14).value)
            if not customer or not business or abs(annual) <= 0:
                continue
            q1 = safe_num(ws.cell(row=row, column=10).value)
            q2 = safe_num(ws.cell(row=row, column=11).value)
            q3 = safe_num(ws.cell(row=row, column=12).value)
            q4 = safe_num(ws.cell(row=row, column=13).value)
            rows.append(
                {
                    "department": "泡泡网",
                    "customer": customer,
                    "businessType": normalize_business("泡泡网", business),
                    "annualRevenue": annual,
                    "monthlyRevenue": add_monthly_from_quarters(q1, q2, q3, q4),
                    "source": "泡泡网发布额",
                }
            )
        return rows
    finally:
        wb.close()


def find_budget_columns(ws: openpyxl.worksheet.worksheet.Worksheet) -> Dict[str, int]:
    columns: Dict[str, int] = {}
    for row in range(1, min(ws.max_row, 8) + 1):
        for col in range(1, min(ws.max_column, 40) + 1):
            value = text(ws.cell(row=row, column=col).value)
            if not value:
                continue
            if "客户名称" in value:
                columns.setdefault("customer", col)
            elif value == "业务类型":
                columns.setdefault("business", col)
            elif "Q1" in value and "预算" in value:
                columns["q1"] = col
            elif "Q2" in value and "预算" in value:
                columns["q2"] = col
            elif "Q3" in value and "预算" in value:
                columns["q3"] = col
            elif "Q4" in value and "预算" in value:
                columns["q4"] = col
            elif value == "合计" and {"q1", "q2", "q3", "q4"}.issubset(columns):
                columns.setdefault("annual", col)
    return columns


def parse_it168(path: Optional[str]) -> List[Dict[str, Any]]:
    if not path:
        return []
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        rows: List[Dict[str, Any]] = []
        for ws in wb.worksheets:
            cols = find_budget_columns(ws)
            required = {"customer", "business", "q1", "q2", "q3", "q4", "annual"}
            if not required.issubset(cols):
                continue
            current_customer = ""
            for row in range(1, ws.max_row + 1):
                if row_has_total_marker(ws, row):
                    break
                customer = text(ws.cell(row=row, column=cols["customer"]).value) or current_customer
                if customer:
                    current_customer = customer
                business = text(ws.cell(row=row, column=cols["business"]).value)
                annual = safe_num(ws.cell(row=row, column=cols["annual"]).value)
                if not customer or not business or abs(annual) <= 0:
                    continue
                rows.append(
                    {
                        "department": "IT168",
                        "customer": customer,
                        "businessType": normalize_business("IT168", business),
                        "annualRevenue": annual,
                        "monthlyRevenue": add_monthly_from_quarters(
                            safe_num(ws.cell(row=row, column=cols["q1"]).value),
                            safe_num(ws.cell(row=row, column=cols["q2"]).value),
                            safe_num(ws.cell(row=row, column=cols["q3"]).value),
                            safe_num(ws.cell(row=row, column=cols["q4"]).value),
                        ),
                        "source": ws.title,
                    }
                )
        return rows
    finally:
        wb.close()


def parse_itpub(path: Optional[str]) -> List[Dict[str, Any]]:
    if not path:
        return []
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        ws = wb.worksheets[0]
        rows: List[Dict[str, Any]] = []
        current_customer = ""
        for row in range(6, ws.max_row + 1):
            if row_has_total_marker(ws, row):
                break
            customer = text(ws.cell(row=row, column=1).value) or current_customer
            if customer:
                current_customer = customer
            if not customer:
                continue
            traditional = safe_num(ws.cell(row=row, column=19).value)
            if abs(traditional) > 0:
                rows.append(
                    {
                        "department": "ITPUB",
                        "customer": customer,
                        "businessType": "传统",
                        "annualRevenue": traditional,
                        "monthlyRevenue": add_monthly_from_quarters(
                            safe_num(ws.cell(row=row, column=15).value),
                            safe_num(ws.cell(row=row, column=16).value),
                            safe_num(ws.cell(row=row, column=17).value),
                            safe_num(ws.cell(row=row, column=18).value),
                        ),
                        "source": "ITPUB传统",
                    }
                )
            conference = safe_num(ws.cell(row=row, column=20).value) + safe_num(ws.cell(row=row, column=21).value)
            if abs(conference) > 0:
                rows.append(
                    {
                        "department": "ITPUB",
                        "customer": customer,
                        "businessType": "大会",
                        "annualRevenue": conference,
                        "monthlyRevenue": add_monthly_even(conference),
                        "source": "ITPUB大会赞助",
                    }
                )
        return rows
    finally:
        wb.close()


def normalize_business(department: str, raw: str) -> str:
    value = text(raw)
    upper = value.upper()
    if department in {"泡泡网", "IT168"}:
        if "媒体" in value:
            return "媒体业务"
        if "代运营" in value:
            return "账号代运营"
        if "KOC" in upper or "KOL" in upper:
            return "KOC/KOL业务"
    return value


def parse_payroll(path: Optional[str]) -> Dict[str, List[float]]:
    categories = {
        "工资": [0.0 for _ in MONTHS],
        "社保": [0.0 for _ in MONTHS],
        "绩效奖金": [0.0 for _ in MONTHS],
        "税前其他": [0.0 for _ in MONTHS],
        "提成": [0.0 for _ in MONTHS],
        "年度奖金": [0.0 for _ in MONTHS],
        "笔记本补贴": [0.0 for _ in MONTHS],
        "裁撤成本": [0.0 for _ in MONTHS],
    }
    if not path:
        categories["人力成本合计"] = [0.0 for _ in MONTHS]
        return categories

    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        ws = wb.worksheets[0]
        column_sets = {
            "工资": list(range(13, 25)),
            "社保": list(range(26, 38)),
            "绩效奖金": list(range(40, 52)),
            "税前其他": list(range(53, 65)),
            "提成": list(range(66, 78)),
            "笔记本补贴": list(range(81, 93)),
            "裁撤成本": list(range(95, 107)),
        }
        for row in range(2, ws.max_row + 1):
            if not any(text(ws.cell(row=row, column=col).value) for col in (1, 3, 9)):
                continue
            for name, cols in column_sets.items():
                for idx, col in enumerate(cols):
                    categories[name][idx] += safe_num(ws.cell(row=row, column=col).value)
            categories["年度奖金"][11] += safe_num(ws.cell(row=row, column=80).value)

        categories["人力成本合计"] = [
            sum(values[idx] for values in categories.values()) for idx in range(12)
        ]
        return categories
    finally:
        wb.close()


def department_monthly_totals(details: List[Dict[str, Any]]) -> Dict[str, List[float]]:
    totals = {department: [0.0 for _ in MONTHS] for department in DEPARTMENTS}
    for row in details:
        department = row.get("department", "")
        if department not in totals:
            totals[department] = [0.0 for _ in MONTHS]
        for idx, amount in enumerate(row.get("monthlyRevenue") or []):
            if idx < 12:
                totals[department][idx] += safe_num(amount)
    return totals


def main() -> None:
    parser = argparse.ArgumentParser(description="Build initial budget preview payload.")
    parser.add_argument("--paopao")
    parser.add_argument("--it168")
    parser.add_argument("--itpub")
    parser.add_argument("--payroll")
    parser.add_argument("--summary-json", action="store_true")
    args = parser.parse_args()

    details = merge_detail_rows(
        [
            *parse_paopao(args.paopao),
            *parse_it168(args.it168),
            *parse_itpub(args.itpub),
        ]
    )
    payroll = parse_payroll(args.payroll)
    payload = {
        "details": details,
        "departments": DEPARTMENTS,
        "departmentMonthlyRevenue": department_monthly_totals(details),
        "payrollMonthly": payroll,
        "sourceFiles": {
            "paopao": Path(args.paopao).name if args.paopao else "",
            "it168": Path(args.it168).name if args.it168 else "",
            "itpub": Path(args.itpub).name if args.itpub else "",
            "payroll": Path(args.payroll).name if args.payroll else "",
        },
        "notes": [
            "发布额按季度除以三拆到月份；ITPUB大会赞助按全年除以十二。",
            "成本率、返点率由二级明细人工填写后实时计算。",
            "年度奖金按用户确认口径放到12月。",
        ],
    }
    if args.summary_json:
        print("SUMMARY_JSON:" + json.dumps(payload, ensure_ascii=True, allow_nan=False))
    else:
        print(json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
