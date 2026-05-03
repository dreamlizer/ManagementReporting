# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

import openpyxl

from build_accumulated_settlement_from_monthly import (
    FormulaEvaluator,
    load_month_matrix,
    numeric_or_none,
)
from demo_mapping import (
    DEMO_REVENUE_GROUP_DISPLAY,
    DEMO_SETTLEMENT_GROUP_DISPLAY_CELLS,
)
from rule_constants import (
    FINAL_ALLOCATED_HEADCOUNT_ROW,
    FINAL_BELOW_OPERATING_ROWS,
    FINAL_EXECUTIVE_COLUMN_SPECS,
    FINAL_FORMAL_HEADCOUNT_ROW,
    FINAL_GROSS_PROFIT_ROW,
    FINAL_GROUP_SUMMARY_COL,
    FINAL_INTERN_HEADCOUNT_ROW,
    FINAL_LABOR_COST_ROW,
    FINAL_MAIN_DEPARTMENT_SPECS,
    FINAL_OPERATING_EXPENSE_ROW,
    FINAL_OUTSOURCED_HEADCOUNT_ROW,
    FINAL_PROFIT_ROW,
    FINAL_PUBLISH_ROW,
    PUBLISH_REPORT_COMPONENT_COLS,
    PUBLISH_REPORT_FORMAL_HEADCOUNT_ROW,
    PUBLISH_REPORT_SHEET_NAME,
    REPORT_MONTHS,
)

TEN_THOUSAND = 10000.0
ALL_MONTHS = REPORT_MONTHS
GROUP_SUMMARY_COL = FINAL_GROUP_SUMMARY_COL
PUBLISH_ROW = FINAL_PUBLISH_ROW
GROSS_PROFIT_ROW = FINAL_GROSS_PROFIT_ROW
LABOR_COST_ROW = FINAL_LABOR_COST_ROW
OPERATING_EXPENSE_ROW = FINAL_OPERATING_EXPENSE_ROW
PROFIT_ROW = FINAL_PROFIT_ROW
BELOW_OPERATING_ROWS = FINAL_BELOW_OPERATING_ROWS
FORMAL_HEADCOUNT_ROW = FINAL_FORMAL_HEADCOUNT_ROW
INTERN_HEADCOUNT_ROW = FINAL_INTERN_HEADCOUNT_ROW
OUTSOURCED_HEADCOUNT_ROW = FINAL_OUTSOURCED_HEADCOUNT_ROW
ALLOCATED_HEADCOUNT_ROW = FINAL_ALLOCATED_HEADCOUNT_ROW
HEADCOUNT_DETAIL_ROWS = (
    FORMAL_HEADCOUNT_ROW,
    INTERN_HEADCOUNT_ROW,
    OUTSOURCED_HEADCOUNT_ROW,
    ALLOCATED_HEADCOUNT_ROW,
)
BUDGET_FALLBACKS_BY_YEAR = {
    # 2026老板报表截图中的集团合计预算口径，单位：万元。
    2026: {
        "publishBudget": 3844.0,
        "profitBudget": 33.0,
    }
}

MAIN_DEPARTMENTS = [dict(item) for item in FINAL_MAIN_DEPARTMENT_SPECS]
EXECUTIVE_COLUMNS = [dict(item) for item in FINAL_EXECUTIVE_COLUMN_SPECS]
DEMO_DASHBOARD_SIGNAL_NAMES = {
    display_name
    for display_name in DEMO_REVENUE_GROUP_DISPLAY.values()
    if display_name
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build management dashboard data from monthly settlement files.")
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--template", required=True)
    parser.add_argument("--summary-json", action="store_true")
    for month in ALL_MONTHS:
        parser.add_argument(f"--month{month}")
    return parser.parse_args()


def safe_num(value: Any) -> float:
    if isinstance(value, (int, float)):
        return float(value)
    return 0.0


def to_wan(value: float) -> float:
    return value / TEN_THOUSAND


def ratio(numerator: float, denominator: float) -> float | None:
    if abs(denominator) < 1e-9:
        return None
    return numerator / denominator


def metric_sum(month_matrices: Dict[int, Dict[tuple[int, int], float | None]], row: int, col: int) -> float:
    return sum(safe_num(matrix.get((row, col))) for matrix in month_matrices.values())


def build_metric_bundle(month_matrices: Dict[int, Dict[tuple[int, int], float | None]], col: int) -> Dict[str, float | None]:
    publish = metric_sum(month_matrices, PUBLISH_ROW, col)
    gross = metric_sum(month_matrices, GROSS_PROFIT_ROW, col)
    labor = metric_sum(month_matrices, LABOR_COST_ROW, col)
    expense = metric_sum(month_matrices, OPERATING_EXPENSE_ROW, col)
    profit = metric_sum(month_matrices, PROFIT_ROW, col)
    return {
        "publishAmount": to_wan(publish),
        "grossProfit": to_wan(gross),
        "grossMargin": ratio(gross, publish),
        "laborCost": to_wan(labor),
        "operatingExpense": to_wan(expense),
        "profit": to_wan(profit),
        "profitMargin": ratio(profit, publish),
    }


def build_month_trend(month_matrices: Dict[int, Dict[tuple[int, int], float | None]]) -> List[Dict[str, float | int | None]]:
    trend = []
    for month in sorted(month_matrices):
        matrix = month_matrices[month]
        publish = safe_num(matrix.get((PUBLISH_ROW, GROUP_SUMMARY_COL)))
        gross = safe_num(matrix.get((GROSS_PROFIT_ROW, GROUP_SUMMARY_COL)))
        labor = safe_num(matrix.get((LABOR_COST_ROW, GROUP_SUMMARY_COL)))
        profit = safe_num(matrix.get((PROFIT_ROW, GROUP_SUMMARY_COL)))
        trend.append(
            {
                "month": month,
                "publishAmount": to_wan(publish),
                "grossProfit": to_wan(gross),
                "grossMargin": ratio(gross, publish),
                "laborCost": to_wan(labor),
                "profit": to_wan(profit),
                "profitMargin": ratio(profit, publish),
            }
        )
    return trend


def read_headcount_from_report(path: Path) -> float | None:
    wb = openpyxl.load_workbook(path, data_only=False)
    try:
        if PUBLISH_REPORT_SHEET_NAME not in wb.sheetnames:
            return None
        evaluator = FormulaEvaluator(wb)
        value = numeric_or_none(evaluator.get_value(PUBLISH_REPORT_SHEET_NAME, PUBLISH_REPORT_FORMAL_HEADCOUNT_ROW, 2))
        return value if value is not None and abs(value) > 1e-9 else None
    except Exception:
        return None
    finally:
        wb.close()


def build_headcount_summary(
    month_matrices: Dict[int, Dict[tuple[int, int], float | None]],
    month_paths: Dict[int, Path],
) -> Dict[str, float | int | None]:
    if not month_matrices:
        return {
            "latestMonth": None,
            "currentTotal": None,
            "periodAverage": None,
            "formal": None,
            "intern": None,
            "outsourced": None,
            "allocated": None,
        }

    ordered_months = sorted(month_matrices)
    latest_month = ordered_months[-1]
    latest_matrix = month_matrices[latest_month]

    report_headcount = read_headcount_from_report(month_paths[latest_month]) if latest_month in month_paths else None

    def non_zero_average(values: List[float]) -> float | None:
        non_zero = [value for value in values if abs(value) > 1e-9]
        return (sum(non_zero) / len(non_zero)) if non_zero else None

    formal_by_report_components = [
        non_zero_average([safe_num(month_matrices[month].get((FORMAL_HEADCOUNT_ROW, col))) for month in ordered_months])
        for col in PUBLISH_REPORT_COMPONENT_COLS
    ]
    intern_by_latest = safe_num(latest_matrix.get((INTERN_HEADCOUNT_ROW, GROUP_SUMMARY_COL)))
    outsourced_by_latest = safe_num(latest_matrix.get((OUTSOURCED_HEADCOUNT_ROW, GROUP_SUMMARY_COL)))
    allocated_by_latest = safe_num(latest_matrix.get((ALLOCATED_HEADCOUNT_ROW, GROUP_SUMMARY_COL)))
    formal_average = sum(value for value in formal_by_report_components if value is not None) or None
    formal_count = report_headcount if report_headcount is not None else formal_average

    return {
        "latestMonth": latest_month,
        "currentTotal": formal_count,
        "periodAverage": formal_average,
        "formal": formal_count,
        "intern": intern_by_latest or None,
        "outsourced": outsourced_by_latest or None,
        "allocated": allocated_by_latest or None,
    }


def monthly_file_uses_demo_display(path: Path) -> bool:
    if not path.exists():
        return False
    try:
        wb = openpyxl.load_workbook(path, data_only=False)
    except Exception:
        return False
    try:
        for ws in wb.worksheets:
            for cell_ref in DEMO_SETTLEMENT_GROUP_DISPLAY_CELLS:
                value = str(ws[cell_ref].value or "").strip()
                if value in DEMO_DASHBOARD_SIGNAL_NAMES:
                    return True
    finally:
        wb.close()
    return False


def should_use_demo_display(month_paths: Dict[int, Path]) -> bool:
    return any(monthly_file_uses_demo_display(path) for path in month_paths.values())


def dashboard_display_name(name: Any, use_demo_display: bool) -> str:
    text = str(name or "")
    if not use_demo_display:
        return text
    if text == "集团合计":
        return DEMO_REVENUE_GROUP_DISPLAY.get("合计", text)
    return DEMO_REVENUE_GROUP_DISPLAY.get(text, text)


def build_departments(
    month_matrices: Dict[int, Dict[tuple[int, int], float | None]],
    use_demo_display: bool = False,
) -> List[Dict[str, Any]]:
    rows = []
    for spec in MAIN_DEPARTMENTS:
        item = build_metric_bundle(month_matrices, int(spec["col"]))
        if all(abs(float(item[key] or 0)) < 0.005 for key in ("publishAmount", "grossProfit", "laborCost", "profit")):
            continue
        rows.append({"name": dashboard_display_name(spec["name"], use_demo_display), **item})
    return rows


def build_executive_rows(
    month_matrices: Dict[int, Dict[tuple[int, int], float | None]],
    use_demo_display: bool = False,
) -> List[Dict[str, Any]]:
    return [
        {
            "name": dashboard_display_name(spec["name"], use_demo_display),
            "kind": spec["kind"],
            **build_metric_bundle(month_matrices, int(spec["col"])),
        }
        for spec in EXECUTIVE_COLUMNS
    ]


def build_pie_segments(departments: List[Dict[str, Any]]) -> List[Dict[str, float | str]]:
    positive = [item for item in departments if float(item.get("publishAmount") or 0) > 0]
    total = sum(float(item["publishAmount"]) for item in positive)
    if total <= 0:
        return []

    ordered = sorted(positive, key=lambda item: float(item["publishAmount"]), reverse=True)
    segments: List[Dict[str, float | str]] = []
    other_value = 0.0
    for index, item in enumerate(ordered):
        value = float(item["publishAmount"])
        share = value / total
        if index >= 7 or share < 0.03:
            other_value += value
            continue
        segments.append({"name": str(item["name"]), "value": value, "share": share})

    if other_value > 0:
        segments.append({"name": "Others", "value": other_value, "share": other_value / total})
    return segments


def build_profit_rank(departments: List[Dict[str, Any]]) -> Dict[str, List[Dict[str, float | str | None]]]:
    ordered = sorted(departments, key=lambda item: float(item.get("profit") or 0), reverse=True)
    compact = [
        {
            "name": item["name"],
            "profit": item["profit"],
            "publishAmount": item["publishAmount"],
            "profitMargin": item["profitMargin"],
        }
        for item in ordered
    ]
    return {
        "top": compact[:5],
        "bottom": list(reversed(compact[-5:])),
    }


def build_waterfall(month_matrices: Dict[int, Dict[tuple[int, int], float | None]]) -> List[Dict[str, float | str]]:
    publish = metric_sum(month_matrices, PUBLISH_ROW, GROUP_SUMMARY_COL)
    gross = metric_sum(month_matrices, GROSS_PROFIT_ROW, GROUP_SUMMARY_COL)
    labor = metric_sum(month_matrices, LABOR_COST_ROW, GROUP_SUMMARY_COL)
    total_expense = metric_sum(month_matrices, OPERATING_EXPENSE_ROW, GROUP_SUMMARY_COL)
    below_operating = sum(metric_sum(month_matrices, row, GROUP_SUMMARY_COL) for row in BELOW_OPERATING_ROWS)
    sales_cost = publish - gross
    non_labor_expense = total_expense - labor
    profit = metric_sum(month_matrices, PROFIT_ROW, GROUP_SUMMARY_COL)
    below_change = -to_wan(below_operating)
    return [
        {"name": "发布额", "value": to_wan(publish), "kind": "start"},
        {"name": "销售成本", "value": -to_wan(sales_cost), "kind": "expense"},
        {"name": "销售毛利", "value": to_wan(gross), "kind": "subtotal"},
        {"name": "人力成本", "value": -to_wan(labor), "kind": "expense"},
        {"name": "其他运营费用", "value": -to_wan(non_labor_expense), "kind": "expense"},
        {"name": "其他收支", "value": below_change, "kind": "gain" if below_change >= 0 else "expense"},
        {"name": "净利润", "value": to_wan(profit), "kind": "result"},
    ]


def read_template_metric(template_path: Path, sheet_index: int, row: int, col: int) -> float | None:
    if not template_path.exists():
        return None
    wb = openpyxl.load_workbook(template_path, data_only=False)
    try:
        if sheet_index >= len(wb.sheetnames):
            return None
        sheet_name = wb.sheetnames[sheet_index]
        evaluator = FormulaEvaluator(wb)
        value = numeric_or_none(evaluator.get_value(sheet_name, row, col))
        return value
    except Exception:
        return None
    finally:
        wb.close()


def build_comparisons(year: int, template_path: Path, overview: Dict[str, float | None]) -> Dict[str, Any]:
    prior_publish = read_template_metric(template_path, 2, 3, 17)
    prior_operating_profit = read_template_metric(template_path, 2, 26, 17)
    prior_net_profit = read_template_metric(template_path, 2, 39, 17)
    budget_publish = read_template_metric(template_path, 2, 50, 2)
    budget_profit = read_template_metric(template_path, 2, 52, 2)
    fallback_budget = BUDGET_FALLBACKS_BY_YEAR.get(year, {})
    budget_publish = budget_publish if budget_publish is not None else fallback_budget.get("publishBudget")
    budget_profit = budget_profit if budget_profit is not None else fallback_budget.get("profitBudget")

    current_publish = float(overview["publishAmount"] or 0)
    current_profit = float(overview["profit"] or 0)

    return {
        "priorYear": {
            "publishAmount": prior_publish,
            "operatingProfit": prior_operating_profit,
            "netProfit": prior_net_profit,
            "publishChange": current_publish - prior_publish if prior_publish is not None else None,
            "publishChangeRate": ratio(current_publish - prior_publish, prior_publish) if prior_publish is not None else None,
            "profitChange": current_profit - prior_net_profit if prior_net_profit is not None else None,
            "profitChangeRate": ratio(current_profit - prior_net_profit, abs(prior_net_profit)) if prior_net_profit is not None else None,
        },
        "budget": {
            "publishBudget": budget_publish,
            "publishCompletion": ratio(current_publish, budget_publish) if budget_publish else None,
            "profitBudget": budget_profit,
            "profitCompletion": ratio(current_profit, budget_profit) if budget_profit else None,
        },
    }


def fmt_wan(value: float | None) -> str:
    if value is None:
        return "--"
    return f"{value:,.0f}"


def fmt_pct(value: float | None) -> str:
    if value is None:
        return "--"
    return f"{value * 100:.0f}%"


def build_insights(
    overview: Dict[str, float | None],
    departments: List[Dict[str, Any]],
    comparisons: Dict[str, Any],
) -> List[str]:
    insights = []
    sorted_by_publish = sorted(departments, key=lambda item: float(item.get("publishAmount") or 0), reverse=True)
    top_publish = "、".join(str(item["name"]) for item in sorted_by_publish[:3])
    if top_publish:
        insights.append(f"累计发布额 {fmt_wan(float(overview['publishAmount'] or 0))} 万元，收入主要来自 {top_publish}。")

    profit = float(overview["profit"] or 0)
    gross_margin = overview.get("grossMargin")
    profit_margin = overview.get("profitMargin")
    profit_word = "净利润" if profit >= 0 else "净亏损"
    insights.append(f"销售毛利率 {fmt_pct(gross_margin)}，净利率 {fmt_pct(profit_margin)}，当前{profit_word} {fmt_wan(abs(profit))} 万元。")

    if departments:
        worst = min(departments, key=lambda item: float(item.get("profit") or 0))
        insights.append(f"利润压力最大的部门是 {worst['name']}，利润 {fmt_wan(float(worst.get('profit') or 0))} 万元。")

    yoy = comparisons.get("priorYear", {})
    if yoy.get("publishChange") is not None:
        direction = "增加" if float(yoy["publishChange"]) >= 0 else "减少"
        insights.append(f"较去年同期发布额{direction} {fmt_wan(abs(float(yoy['publishChange'])))} 万元，变动率 {fmt_pct(yoy.get('publishChangeRate'))}。")
    else:
        insights.append("预算与去年同期数据会按累计模板中可读取的口径展示；如源表仍为外部链接公式，页面会保留提示，不强行估算。")

    return insights


def build_summary(
    year: int,
    months: List[int],
    template_path: Path,
    month_matrices: Dict[int, Dict[tuple[int, int], float | None]],
    month_paths: Dict[int, Path],
) -> Dict[str, Any]:
    use_demo_display = should_use_demo_display(month_paths)
    overview = build_metric_bundle(month_matrices, GROUP_SUMMARY_COL)
    trend = build_month_trend(month_matrices)
    departments = build_departments(month_matrices, use_demo_display)
    executive_rows = build_executive_rows(month_matrices, use_demo_display)
    comparisons = build_comparisons(year, template_path, overview)
    return {
        "generatedAt": datetime.now().isoformat(),
        "year": year,
        "months": months,
        "demoDisplay": use_demo_display,
        "unit": "万元",
        "overview": overview,
        "headcount": build_headcount_summary(month_matrices, month_paths),
        "trend": trend,
        "departments": departments,
        "executiveRows": executive_rows,
        "pieSegments": build_pie_segments(departments),
        "profitRank": build_profit_rank(departments),
        "waterfall": build_waterfall(month_matrices),
        "comparisons": comparisons,
        "insights": build_insights(overview, departments, comparisons),
        "notes": [
            "金额已按老板报表习惯折算为万元。",
            "收入构成按主部门正向发布额汇总，小于 3% 或排序靠后的部门会合并为 Others。",
            "预算数据若来自 Excel 外部链接且无法由本地脚本计算，会在前端显示为待 Excel 口径补齐。",
        ],
    }


def main() -> None:
    args = parse_args()
    provided_files = {month: getattr(args, f"month{month}") for month in ALL_MONTHS}
    provided_months = [month for month, file_path in provided_files.items() if file_path]
    if not provided_months:
        raise RuntimeError("请至少上传 1 个月度决算文件。")

    month_paths = {
        month: Path(file_path)
        for month, file_path in provided_files.items()
        if file_path
    }
    month_matrices = {
        month: load_month_matrix(path)
        for month, path in month_paths.items()
    }

    summary = build_summary(args.year, provided_months, Path(args.template), month_matrices, month_paths)
    if args.summary_json:
        print("SUMMARY_JSON:" + json.dumps(summary, ensure_ascii=False))
    else:
        print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
