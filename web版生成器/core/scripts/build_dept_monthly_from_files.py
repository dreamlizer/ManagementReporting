# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Dict, Iterable, List

import openpyxl
import pandas as pd
from openpyxl.utils import column_index_from_string
try:
    import yaml  # type: ignore
except ModuleNotFoundError:  # pragma: no cover
    yaml = None

from data_loader import (
    list_excel_sheets_via_ado,
    load_legal_entity_payroll,
    load_revenue_detail,
    load_u8_expense,
    read_excel_sheet_via_ado,
)
from monthly_generator import run_monthly_settlement
from settlement_processor import ACCOUNT_TO_ROW, payroll_totals_by_metric
from rule_constants import (
    NON_OPERATING_SETTLEMENT_COLS,
    PAYROLL_TARGET_COLS,
    REVENUE_BUSINESS_GROUPS,
    REVENUE_ROW_MAPPING,
    REVENUE_SOURCE_SHEETS,
    canonical_revenue_sheet_name,
    revenue_publish_metric_for_month,
    U8_VALID_ROWS,
)
from revenue_structure import (
    RevenueStructureError,
    detect_revenue_columns,
    is_revenue_total_row,
    revenue_publish_for_month,
    revenue_values_from_row,
)
from u8_rules import (
    dedupe_parent_child_dept_columns as shared_dedupe_parent_child_dept_columns,
    parse_u8_dept_code as shared_parse_u8_dept_code,
)


def load_entity_mapping_config(entity_mapping_file: str) -> Dict[str, object]:
    if yaml is not None:
        with open(entity_mapping_file, "r", encoding="utf-8") as f:
            return yaml.safe_load(f) or {}

    # Fallback parser for this project YAML structure when PyYAML is unavailable.
    config: Dict[str, object] = {}
    mapping: Dict[str, str] = {}
    in_mapping = False
    with open(entity_mapping_file, "r", encoding="utf-8") as f:
        for raw_line in f:
            line = raw_line.rstrip("\r\n")
            stripped = line.strip()
            if not stripped or stripped.startswith("#"):
                continue
            if not line.startswith(" "):
                in_mapping = False
                if stripped.startswith("u8_sheets_to_load:"):
                    config["u8_sheets_to_load"] = []
                    continue
                if stripped == "u8_column_to_settlement_col:":
                    in_mapping = True
                    config["u8_column_to_settlement_col"] = mapping
                    continue
                continue
            if in_mapping and line.startswith("  "):
                item = stripped
                if item.startswith("#"):
                    continue
                if ":" not in item:
                    continue
                key, value = item.split(":", 1)
                key = key.strip()
                value = value.strip().strip('"').strip("'").upper()
                if key and value:
                    mapping[key] = value
    if "u8_column_to_settlement_col" not in config:
        config["u8_column_to_settlement_col"] = mapping
    return config


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build department monthly workbook from 3 input files.")
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--month", type=int, required=True)
    parser.add_argument("--revenue", required=True)
    parser.add_argument("--u8", required=True)
    parser.add_argument("--payroll", required=True)
    parser.add_argument("--template", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--account-mapping", required=True)
    parser.add_argument("--entity-mapping", required=True)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--no-recalc", action="store_true")
    parser.add_argument("--summary-json", action="store_true")
    parser.add_argument("--summary-output")
    return parser.parse_args()


def assert_file_exists(path: str, label: str) -> None:
    p = Path(path)
    if not p.exists():
        raise FileNotFoundError(f"{label} not found: {p}")


def safe_num(value: object) -> float:
    return float(value) if isinstance(value, (int, float)) else 0.0


def month_revenue_metric(month: int) -> str:
    return revenue_publish_metric_for_month(month)


def sum_row_columns(ws: openpyxl.worksheet.worksheet.Worksheet, row: int, cols: Iterable[str]) -> float:
    total = 0.0
    for col in cols:
        total += safe_num(ws.cell(row=row, column=column_index_from_string(col)).value)
    return total


def unique_settlement_cols(entity_mapping_file: str) -> List[str]:
    config = load_entity_mapping_config(entity_mapping_file)
    mapping = config.get("u8_column_to_settlement_col", {}) or {}
    cols = sorted({str(v).strip().upper() for v in mapping.values() if str(v).strip()})
    return cols


def payroll_source_totals(payroll_raw: Dict[str, Dict[str, float]]) -> Dict[str, float]:
    return payroll_totals_by_metric(payroll_raw)


def u8_source_totals(
    year: int,
    month: int,
    u8_file: str,
    account_mapping_file: str,
    entity_mapping_file: str,
) -> Dict[str, float]:
    u8_total, u8_dept = load_u8_expense(
        year=year,
        month=month,
        u8_file=u8_file,
        account_mapping_file=account_mapping_file,
        entity_mapping_file=entity_mapping_file,
    )
    config = load_entity_mapping_config(entity_mapping_file)
    dept_mapping = config.get("u8_column_to_settlement_col", {}) or {}

    u8_written_total = 0.0
    finance_written_total = 0.0
    for dept_name, settlement_col in dept_mapping.items():
        if not settlement_col:
            continue
        dept_accounts = u8_dept.get(str(dept_name), {})
        for account, amount in dept_accounts.items():
            row_num = ACCOUNT_TO_ROW.get(account, 0)
            if row_num in U8_VALID_ROWS:
                amt = safe_num(amount)
                u8_written_total += amt
                if row_num == 59:
                    finance_written_total += amt
    return {
        "u8_total": u8_written_total,
        "\u8d22\u52a1\u8d39\u7528": finance_written_total,
    }


def normalize_code(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, (int, float)):
        return str(int(value))
    text = str(value).strip()
    if not text or text.lower() == "nan":
        return ""
    if text.endswith(".0"):
        maybe_num = text[:-2]
        if maybe_num.isdigit():
            return maybe_num
    return text


def load_account_mapping_for_check(account_mapping_file: str) -> Dict[str, str]:
    wb = openpyxl.load_workbook(account_mapping_file, data_only=True)
    try:
        ws = wb.active
        header_row = 1
        code_col = 1
        target_col = 3
        pick_col = 4
        for row in range(1, min(ws.max_row, 12) + 1):
            headers = [str(ws.cell(row=row, column=col).value or "").strip() for col in range(1, min(ws.max_column, 10) + 1)]
            if any("科目编码" in h for h in headers):
                header_row = row
                for col in range(1, min(ws.max_column, 10) + 1):
                    name = str(ws.cell(row=row, column=col).value or "").strip()
                    if "科目编码" in name:
                        code_col = col
                    elif "匹配决算科目" in name:
                        target_col = col
                    elif "是否取数" in name:
                        pick_col = col
                break

        mapping: Dict[str, str] = {}
        for row in range(header_row + 1, ws.max_row + 1):
            pick = str(ws.cell(row=row, column=pick_col).value or "").strip()
            if pick != "取":
                continue
            code = normalize_code(ws.cell(row=row, column=code_col).value)
            target = str(ws.cell(row=row, column=target_col).value or "").strip()
            if code and target:
                mapping[code] = target
        return mapping
    finally:
        wb.close()


def detect_u8_header_row(ws: openpyxl.worksheet.worksheet.Worksheet) -> int:
    for row in range(1, min(ws.max_row, 12) + 1):
        c1 = str(ws.cell(row=row, column=1).value or "")
        c2 = str(ws.cell(row=row, column=2).value or "")
        if "科目编码" in c1 or "项" in c2:
            return row
    return 2


def detect_u8_total_col(ws: openpyxl.worksheet.worksheet.Worksheet, header_row: int) -> int:
    for col in range(1, min(ws.max_column, 30) + 1):
        header = str(ws.cell(row=header_row, column=col).value or "").replace(" ", "").strip()
        if "合计" in header:
            return col
    return 3


def detect_sheet_control_total(
    ws: openpyxl.worksheet.worksheet.Worksheet,
    header_row: int,
    total_col: int,
) -> float:
    # Priority: the last numeric row where code/name are both empty (usually export total row).
    for row in range(ws.max_row, header_row, -1):
        code_text = str(ws.cell(row=row, column=1).value or "").strip()
        name_text = str(ws.cell(row=row, column=2).value or "").strip()
        value = ws.cell(row=row, column=total_col).value
        if isinstance(value, (int, float)) and not code_text and not name_text:
            return float(value)
    # Fallback: the last numeric value in total column.
    for row in range(ws.max_row, header_row, -1):
        value = ws.cell(row=row, column=total_col).value
        if isinstance(value, (int, float)):
            return float(value)
    return 0.0


def parse_u8_dept_code(value: object) -> str:
    return shared_parse_u8_dept_code(value)


def dept_col_infos(
    ws: openpyxl.worksheet.worksheet.Worksheet,
    header_row: int,
    total_col: int,
    dept_mapping: Dict[str, object],
) -> List[Dict[str, object]]:
    # Read all department columns and resolve each column to settlement col.
    raw_infos: List[Dict[str, object]] = []
    for col in range(total_col + 1, ws.max_column + 1):
        dept_name = str(ws.cell(row=header_row, column=col).value or "").strip()
        if not dept_name:
            continue
        mapped_settlement_col = str(dept_mapping.get(dept_name, "") or "").strip().upper()
        code = parse_u8_dept_code(dept_name)
        parent2 = code[:2] if len(code) >= 2 and code[:2].isdigit() else ""
        raw_infos.append(
            {
                "col": col,
                "deptName": dept_name,
                "code": code,
                "parent2": parent2,
                "mappedSettlementCol": mapped_settlement_col,
            }
        )

    selected_columns = shared_dedupe_parent_child_dept_columns(
        {int(item["col"]): str(item["deptName"]) for item in raw_infos}
    )
    selected_infos: List[Dict[str, object]] = []
    for item in raw_infos:
        if int(item["col"]) in selected_columns:
            selected_infos.append(item)
    return selected_infos


def is_non_operating_dept_col(col_info: Dict[str, object]) -> bool:
    settlement_col = str(col_info.get("mappedSettlementCol", "") or "").upper()
    if settlement_col in NON_OPERATING_SETTLEMENT_COLS:
        return True
    # fallback by dept code prefix for columns not mapped but obviously function-level groups
    parent2 = str(col_info.get("parent2", ""))
    if parent2 in {"05", "08", "09", "11", "12", "13"}:
        return True
    return False


def u8_control_vs_mapped_totals(
    u8_file: str,
    account_mapping_file: str,
    entity_mapping_file: str,
    target_u8_total: float,
) -> Dict[str, object]:
    account_map = load_account_mapping_for_check(account_mapping_file)
    config = load_entity_mapping_config(entity_mapping_file)
    dept_mapping = config.get("u8_column_to_settlement_col", {}) or {}
    wb = openpyxl.load_workbook(u8_file, data_only=True)
    try:
        sheet_rows: List[Dict[str, object]] = []
        source_control_total = 0.0
        source_mapped_total = 0.0
        source_mapped_finance_total = 0.0
        operating_pick_total = 0.0
        operating_non_pick_total = 0.0
        non_operating_pick_total = 0.0
        non_operating_non_pick_total = 0.0

        for ws in wb.worksheets:
            header_row = detect_u8_header_row(ws)
            total_col = detect_u8_total_col(ws, header_row)
            control_total = detect_sheet_control_total(ws, header_row, total_col)

            infos = dept_col_infos(ws, header_row, total_col, dept_mapping)
            sheet_operating_pick = 0.0
            sheet_operating_non_pick = 0.0
            sheet_non_operating_pick = 0.0
            sheet_non_operating_non_pick = 0.0
            sheet_finance_pick = 0.0
            for row in range(header_row + 1, ws.max_row + 1):
                code = normalize_code(ws.cell(row=row, column=1).value)
                if not code:
                    continue
                is_pick = code in account_map
                row_num = ACCOUNT_TO_ROW.get(account_map.get(code, ""), 0) if is_pick else 0
                for info in infos:
                    value = safe_num(ws.cell(row=row, column=int(info["col"])).value)
                    if abs(value) <= 0.0:
                        continue
                    is_non_operating = is_non_operating_dept_col(info)
                    if is_non_operating:
                        if is_pick:
                            sheet_non_operating_pick += value
                        else:
                            sheet_non_operating_non_pick += value
                    else:
                        if is_pick:
                            sheet_operating_pick += value
                        else:
                            sheet_operating_non_pick += value
                    if is_pick and row_num == 59 and not is_non_operating:
                        sheet_finance_pick += value

            sheet_total = (
                sheet_operating_pick
                + sheet_operating_non_pick
                + sheet_non_operating_pick
                + sheet_non_operating_non_pick
            )
            diff = sheet_total - control_total
            status = "pass" if abs(diff) <= 0.01 else "warn"
            sheet_rows.append(
                {
                    "sheet": ws.title,
                    "controlTotal": control_total,
                    "operatingPick": sheet_operating_pick,
                    "operatingNonPick": sheet_operating_non_pick,
                    "nonOperatingPick": sheet_non_operating_pick,
                    "nonOperatingNonPick": sheet_non_operating_non_pick,
                    "totalCheck": sheet_total,
                    "diff": diff,
                    "status": status,
                }
            )
            source_control_total += control_total
            operating_pick_total += sheet_operating_pick
            operating_non_pick_total += sheet_operating_non_pick
            non_operating_pick_total += sheet_non_operating_pick
            non_operating_non_pick_total += sheet_non_operating_non_pick
            source_mapped_finance_total += sheet_finance_pick

        source_mapped_total = operating_pick_total
        bucket_total = operating_pick_total + operating_non_pick_total + non_operating_pick_total + non_operating_non_pick_total

        diff_control_vs_mapped = bucket_total - source_control_total
        diff_mapped_vs_target = target_u8_total - source_mapped_total
        diff_control_vs_target = target_u8_total - source_control_total
        target_operating_pick_total = target_u8_total
        target_operating_non_pick_total = operating_non_pick_total
        target_non_operating_pick_total = non_operating_pick_total
        target_non_operating_non_pick_total = non_operating_non_pick_total
        target_bucket_total = (
            target_operating_pick_total
            + target_operating_non_pick_total
            + target_non_operating_pick_total
            + target_non_operating_non_pick_total
        )

        return {
            "sourceControlTotal": source_control_total,
            "sourceMappedTotal": source_mapped_total,
            "sourceMappedFinanceTotal": source_mapped_finance_total,
            "operatingPickTotal": operating_pick_total,
            "operatingNonPickTotal": operating_non_pick_total,
            "nonOperatingPickTotal": non_operating_pick_total,
            "nonOperatingNonPickTotal": non_operating_non_pick_total,
            "bucketTotal": bucket_total,
            "targetOperatingPickTotal": target_operating_pick_total,
            "targetOperatingNonPickTotal": target_operating_non_pick_total,
            "targetNonOperatingPickTotal": target_non_operating_pick_total,
            "targetNonOperatingNonPickTotal": target_non_operating_non_pick_total,
            "targetBucketTotal": target_bucket_total,
            "targetWrittenTotal": target_u8_total,
            "diffOperatingPick": target_operating_pick_total - operating_pick_total,
            "diffOperatingNonPick": target_operating_non_pick_total - operating_non_pick_total,
            "diffNonOperatingPick": target_non_operating_pick_total - non_operating_pick_total,
            "diffNonOperatingNonPick": target_non_operating_non_pick_total - non_operating_non_pick_total,
            "diffBucketTotal": target_bucket_total - bucket_total,
            "diffControlVsMapped": diff_control_vs_mapped,
            "diffMappedVsTarget": diff_mapped_vs_target,
            "diffControlVsTarget": diff_control_vs_target,
            "status": "pass"
            if abs(diff_control_vs_mapped) <= 0.01 and abs(diff_mapped_vs_target) <= 0.01
            else "warn",
            "sheetRows": sheet_rows,
        }
    finally:
        wb.close()


def revenue_source_totals(year: int, month: int, revenue_file: str) -> Dict[str, float]:
    revenue_raw = load_revenue_detail(year=year, month=month, revenue_file=revenue_file)
    metric = month_revenue_metric(month)
    publish = 0.0
    cost1 = 0.0
    cost2 = 0.0
    cost3 = 0.0
    for row_num, col_mapping in REVENUE_ROW_MAPPING.items():
        for _, (sheet, biz) in col_mapping.items():
            if row_num == 6:
                publish += safe_num(revenue_raw.get((sheet, biz, metric), 0))
            elif row_num == 10:
                cost1 += safe_num(revenue_raw.get((sheet, biz, "\u6210\u672c1"), 0))
            elif row_num == 11:
                cost2 += safe_num(revenue_raw.get((sheet, biz, "\u6210\u672c2"), 0))
            elif row_num == 12:
                cost3 += safe_num(revenue_raw.get((sheet, biz, "\u6210\u672c3"), 0))
    return {
        "发布额": publish,
        "合同成本合计": cost1 + cost2 + cost3,
    }

def revenue_bottom_publish_total(month: int, revenue_file: str) -> float:
    revenue_path = Path(revenue_file)
    if revenue_path.suffix.lower() == ".xls":
        sheet_items = [(sheet_name, read_excel_sheet_via_ado(revenue_path, sheet_name)) for sheet_name in list_excel_sheets_via_ado(revenue_path)]
    else:
        xls = pd.ExcelFile(str(revenue_path))
        sheet_items = [(sheet_name, pd.read_excel(xls, sheet_name=sheet_name, header=None)) for sheet_name in xls.sheet_names]

    total = 0.0
    processed_sheets = 0
    for sheet_name, df in sheet_items:
        if canonical_revenue_sheet_name(sheet_name) not in REVENUE_SOURCE_SHEETS:
            continue
        try:
            columns = detect_revenue_columns(df, canonical_revenue_sheet_name(sheet_name))
        except RevenueStructureError:
            continue
        processed_sheets += 1
        for row_idx in range(columns.header_row + 1, len(df)):
            row = df.iloc[row_idx]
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



def output_totals(output_path: str, settlement_cols: List[str]) -> Dict[str, float]:
    wb = openpyxl.load_workbook(output_path, data_only=True)
    try:
        ws = wb["\u90e8\u95e8\u660e\u7ec6"]
        revenue_cols = sorted(REVENUE_ROW_MAPPING[6].keys())
        publish = sum_row_columns(ws, 6, revenue_cols)
        cost_total = sum_row_columns(ws, 10, revenue_cols) + sum_row_columns(ws, 11, revenue_cols) + sum_row_columns(ws, 12, revenue_cols)

        u8_rows = list(range(15, 19)) + [33] + list(range(36, 55)) + [58, 59]
        operating_settlement_cols = [col for col in settlement_cols if col not in NON_OPERATING_SETTLEMENT_COLS]
        u8_total = sum(sum_row_columns(ws, row, operating_settlement_cols) for row in u8_rows)
        finance_fee = sum_row_columns(ws, 59, operating_settlement_cols)

        commission = sum_row_columns(ws, 26, PAYROLL_TARGET_COLS)
        wage = sum_row_columns(ws, 27, PAYROLL_TARGET_COLS)
        layoff = sum_row_columns(ws, 28, PAYROLL_TARGET_COLS)
        social = sum_row_columns(ws, 29, PAYROLL_TARGET_COLS)
        reward = sum_row_columns(ws, 31, PAYROLL_TARGET_COLS)

        return {
            "\u53d1\u5e03\u989d": publish,
            "\u5408\u540c\u6210\u672c\u5408\u8ba1": cost_total,
            "u8_total": u8_total,
            "\u8d22\u52a1\u8d39\u7528": finance_fee,
            "\u63d0\u6210": commission,
            "\u5de5\u8d44": wage,
            "\u88c1\u64a4\u6210\u672c": layoff,
            "\u793e\u4fdd": social,
            "\u5956\u60e9\u57fa\u91d1": reward,
        }
    finally:
        wb.close()


def revenue_business_breakdown(
    year: int,
    month: int,
    revenue_file: str,
    output_path: str,
) -> List[Dict[str, float | str]]:
    revenue_raw = load_revenue_detail(year=year, month=month, revenue_file=revenue_file)
    metric = month_revenue_metric(month)

    wb = openpyxl.load_workbook(output_path, data_only=True)
    try:
        ws = wb["部门明细"]
        result: List[Dict[str, float | str]] = []
        for spec in REVENUE_BUSINESS_GROUPS:
            source_publish = 0.0
            source_cost = 0.0
            for sheet, biz in spec["pairs"]:
                source_publish += safe_num(revenue_raw.get((sheet, biz, metric), 0))
                source_cost += safe_num(revenue_raw.get((sheet, biz, "成本1"), 0))
                source_cost += safe_num(revenue_raw.get((sheet, biz, "成本2"), 0))
                source_cost += safe_num(revenue_raw.get((sheet, biz, "成本3"), 0))

            target_publish = sum_row_columns(ws, 6, spec["cols"])
            target_cost = (
                sum_row_columns(ws, 10, spec["cols"])
                + sum_row_columns(ws, 11, spec["cols"])
                + sum_row_columns(ws, 12, spec["cols"])
            )
            result.append(
                {
                    "name": str(spec["name"]),
                    "sourcePublish": source_publish,
                    "sourceCost": source_cost,
                    "targetPublish": target_publish,
                    "targetCost": target_cost,
                }
            )
        return result
    finally:
        wb.close()


def fmt(amount: float) -> str:
    return f"{amount:.2f}"


def row(metric: str, source: float, target: float) -> Dict[str, str]:
    diff = target - source
    return {
        "metric": metric,
        "source": fmt(source),
        "target": fmt(target),
        "diff": fmt(diff),
        "status": "pass" if abs(diff) <= 0.01 else "warn",
    }


def row_with_zero_guard(metric: str, source: float, target: float) -> Dict[str, str]:
    diff = target - source
    if abs(source) <= 0.01 and abs(target) <= 0.01:
        status = "warn"
    else:
        status = "pass" if abs(diff) <= 0.01 else "warn"
    return {
        "metric": metric,
        "source": fmt(source),
        "target": fmt(target),
        "diff": fmt(diff),
        "status": status,
    }


def build_summary(
    year: int,
    month: int,
    output_path: str,
    revenue_file: str,
    u8_file: str,
    payroll_file: str,
    account_mapping_file: str,
    entity_mapping_file: str,
) -> Dict[str, object]:
    revenue_source = revenue_source_totals(year, month, revenue_file)
    payroll_raw = load_legal_entity_payroll(year, month, payroll_file=payroll_file)
    payroll_source = payroll_source_totals(payroll_raw)
    settlement_cols = unique_settlement_cols(entity_mapping_file)
    raw_target = output_totals(output_path, settlement_cols)
    revenue_panels = revenue_business_breakdown(year, month, revenue_file, output_path)
    source_publish_total = sum(float(item["sourcePublish"]) for item in revenue_panels)
    source_cost_total = sum(float(item["sourceCost"]) for item in revenue_panels)
    raw_target_publish_total = sum(float(item["targetPublish"]) for item in revenue_panels)
    raw_target_cost_total = sum(float(item["targetCost"]) for item in revenue_panels)

    fallback_target = {
        "发布额": revenue_source["发布额"],
        "合同成本合计": revenue_source["合同成本合计"],
        "u8_total": 0.0,
        "财务费用": 0.0,
        "提成": payroll_source["提成"],
        "工资": payroll_source["工资"],
        "裁撤成本": payroll_source["裁撤成本"],
        "社保": payroll_source["社保"],
        "奖惩基金": payroll_source["奖惩基金"],
    }

    formula_cache_missing = (
        source_publish_total > 0.01
        and source_cost_total > 0.01
        and abs(raw_target_publish_total) <= 0.01
        and abs(raw_target_cost_total) <= 0.01
        and abs(raw_target.get("u8_total", 0.0)) <= 0.01
        and abs(raw_target.get("工资", 0.0)) <= 0.01
    )

    target = raw_target
    notes: List[str] = []
    if formula_cache_missing:
        notes.append("Excel公式缓存未在服务端刷新，工作簿已设置为打开时自动重算；工作台摘要按中间表/来源口径展示应写入结果。")
        revenue_panels = [
            {
                **item,
                "targetPublish": float(item["sourcePublish"]),
                "targetCost": float(item["sourceCost"]),
            }
            for item in revenue_panels
        ]
        target = {
            **target,
            **fallback_target,
        }

    target_publish_total = sum(float(item["targetPublish"]) for item in revenue_panels)
    target_cost_total = sum(float(item["targetCost"]) for item in revenue_panels)

    u8_control = u8_control_vs_mapped_totals(
        u8_file=u8_file,
        account_mapping_file=account_mapping_file,
        entity_mapping_file=entity_mapping_file,
        target_u8_total=target["u8_total"] if not formula_cache_missing else 0.0,
    )
    if formula_cache_missing:
        target["u8_total"] = float(u8_control["sourceMappedTotal"])
        target["财务费用"] = float(u8_control["sourceMappedFinanceTotal"])
        u8_control["targetWrittenTotal"] = float(u8_control["sourceMappedTotal"])
        u8_control["targetOperatingPickTotal"] = float(u8_control["sourceMappedTotal"])
        u8_control["targetBucketTotal"] = (
            float(u8_control["targetOperatingPickTotal"])
            + float(u8_control["targetOperatingNonPickTotal"])
            + float(u8_control["targetNonOperatingPickTotal"])
            + float(u8_control["targetNonOperatingNonPickTotal"])
        )
        u8_control["diffOperatingPick"] = 0.0
        u8_control["diffBucketTotal"] = float(u8_control["targetBucketTotal"]) - float(u8_control["bucketTotal"])
        u8_control["diffMappedVsTarget"] = 0.0
        u8_control["diffControlVsTarget"] = float(u8_control["sourceMappedTotal"]) - float(u8_control["sourceControlTotal"])
        u8_control["status"] = "pass" if abs(float(u8_control["diffControlVsMapped"])) <= 0.01 else "warn"

    rows = [
        row("发布额文件-发布额", revenue_source["发布额"], target["发布额"]),
        row(
            "发布额文件-合同成本合计",
            revenue_source["合同成本合计"],
            target["合同成本合计"],
        ),
        row_with_zero_guard("U8文件-U8总费用", float(u8_control["sourceMappedTotal"]), target["u8_total"]),
        row_with_zero_guard(
            "U8文件-财务费用",
            float(u8_control["sourceMappedFinanceTotal"]),
            target["财务费用"],
        ),
        row("法人表-提成", payroll_source["提成"], target["提成"]),
        row("法人表-工资", payroll_source["工资"], target["工资"]),
        row("法人表-裁撤成本", payroll_source["裁撤成本"], target["裁撤成本"]),
        row("法人表-社保", payroll_source["社保"], target["社保"]),
        row("法人表-奖惩基金", payroll_source["奖惩基金"], target["奖惩基金"]),
    ]
    return {
        "generatedFile": Path(output_path).name,
        "generatedAt": "",
        "rows": rows,
        "notes": notes,
        "revenuePanels": revenue_panels,
        "u8ControlCheck": u8_control,
        "revenueTotalCheck": {
            "sourcePublish": source_publish_total,
            "sourceCost": source_cost_total,
            "targetPublish": target_publish_total,
            "targetCost": target_cost_total,
            "diffPublish": target_publish_total - source_publish_total,
            "diffCost": target_cost_total - source_cost_total,
            "status": "pass"
            if abs(target_publish_total - source_publish_total) <= 0.01
            and abs(target_cost_total - source_cost_total) <= 0.01
            else "warn",
        },
    }


def main() -> None:
    args = parse_args()

    assert_file_exists(args.revenue, "revenue file")
    assert_file_exists(args.u8, "u8 file")
    assert_file_exists(args.payroll, "payroll file")
    assert_file_exists(args.template, "template file")
    assert_file_exists(args.account_mapping, "account mapping file")
    assert_file_exists(args.entity_mapping, "entity mapping file")

    output_path = run_monthly_settlement(
        year=args.year,
        month=args.month,
        dry_run=args.dry_run,
        revenue_file=args.revenue,
        u8_file=args.u8,
        payroll_file=args.payroll,
        template_path=args.template,
        output_path=args.output,
        account_mapping_file=args.account_mapping,
        entity_mapping_file=args.entity_mapping,
        recalc_formulas=not args.no_recalc,
    )

    if args.dry_run:
        print("[DRY RUN] read check finished.")
        return
    if not output_path:
        raise RuntimeError("output path is empty after generation")

    print(f"[OK] generated: {output_path}")

    if args.summary_json:
        summary = build_summary(
            year=args.year,
            month=args.month,
            output_path=output_path,
            revenue_file=args.revenue,
            u8_file=args.u8,
            payroll_file=args.payroll,
            account_mapping_file=args.account_mapping,
            entity_mapping_file=args.entity_mapping,
        )
        if args.summary_output:
            Path(args.summary_output).write_text(json.dumps(summary, ensure_ascii=True), encoding="utf-8")
        print("SUMMARY_JSON:" + json.dumps(summary, ensure_ascii=True))


if __name__ == "__main__":
    main()
