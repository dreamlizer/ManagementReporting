# -*- coding: utf-8 -*-
from __future__ import annotations

import re
import math
from dataclasses import dataclass
from typing import Any, Callable, Dict, Iterable, List, Mapping, Tuple

import pandas as pd

from rule_constants import (
    REVENUE_BIZ_LEVEL_COL_BY_SHEET,
    REVENUE_BUSINESS_GROUPS,
    REVENUE_COST_METRICS,
    REVENUE_REBATE_METRIC,
    REVENUE_SOURCE_SHEETS,
    revenue_publish_metric_for_month,
)
from demo_mapping import revenue_group_display_name


class RevenueStructureError(RuntimeError):
    """Raised when a revenue workbook no longer looks like the expected source table."""


@dataclass(frozen=True)
class RevenueColumns:
    header_row: int
    contract_col: int
    biz_col: int
    publish_1: int
    publish_2: int
    publish_3: int
    publish_total: int
    cost1: int
    cost2: int
    cost3: int
    rebate: int


def normalize_text(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    if not text or text.lower() == "nan":
        return ""
    text = text.replace("（", "(").replace("）", ")")
    return re.sub(r"\s+", "", text)


def safe_num(value: Any) -> float:
    try:
        if isinstance(value, (int, float)):
            number = float(value)
        else:
            text = normalize_text(value).replace(",", "")
            number = float(text) if text else 0.0
        return number if math.isfinite(number) else 0.0
    except Exception:
        return 0.0


def row_text_at(row: Any, col: int) -> str:
    if col < 0 or col >= len(row):
        return ""
    return normalize_text(row.iloc[col])


def _contains_all(text: str, tokens: Iterable[str]) -> bool:
    return all(token in text for token in tokens)


def _month_publish_match(month: int) -> Callable[[str], bool]:
    excluded_tokens = ("成本", "返点", "率", "日期")
    month_pattern = re.compile(rf"(^|[^0-9])0?{month}月份?($|[^0-9])")
    year_month_pattern = re.compile(rf"\d{{4}}[-年/]?0?{month}月份?($|[^0-9])")

    def match(text: str) -> bool:
        has_month = bool(month_pattern.search(text) or year_month_pattern.search(text))
        if not has_month:
            return False
        if "合计" in text or "总计" in text or any(token in text for token in excluded_tokens):
            return False
        return "发布额" in text or bool(year_month_pattern.search(text))

    return match


def _cost_match(number: int) -> Callable[[str], bool]:
    chinese = {1: "一", 2: "二", 3: "三"}[number]

    def match(text: str) -> bool:
        if "率" in text:
            return False
        return (
            f"成本{number}" in text
            or f"成本({number})" in text
            or f"成本{chinese}" in text
            or f"成本({chinese})" in text
        )

    return match


COLUMN_MATCHERS: Dict[str, tuple[str, Callable[[str], bool]]] = {
    "contract": ("合同号", lambda text: text == "合同号"),
    "level_1": ("级别1", lambda text: text in {"级别1", "级别一"} or "级别1" in text),
    "level_2": ("级别2", lambda text: text in {"级别2", "级别二"} or "级别2" in text),
    "level_3": ("级别3", lambda text: text in {"级别3", "级别三"} or "级别3" in text),
    "publish_1": ("1月发布额", _month_publish_match(1)),
    "publish_2": ("2月发布额", _month_publish_match(2)),
    "publish_3": ("3月发布额", _month_publish_match(3)),
    "publish_total": ("发布额合计", lambda text: "发布额" in text and ("合计" in text or "总计" in text)),
    "cost1": ("成本1", _cost_match(1)),
    "cost2": ("成本2", _cost_match(2)),
    "cost3": ("成本3", _cost_match(3)),
    "rebate": ("返点", lambda text: "返点" in text and "率" not in text),
}


def _find_header_row(df: pd.DataFrame) -> int:
    max_probe_row = min(len(df), 80)
    max_probe_col = min(len(df.columns), 12)
    for row_idx in range(max_probe_row):
        for col_idx in range(max_probe_col):
            if normalize_text(df.iloc[row_idx, col_idx]) == "合同号":
                return row_idx
    raise RevenueStructureError("未找到“合同号”表头行")


def _find_column(header_values: List[Any], key: str) -> int:
    label, matcher = COLUMN_MATCHERS[key]
    candidates = [idx for idx, value in enumerate(header_values) if matcher(normalize_text(value))]
    if len(candidates) == 1:
        return candidates[0]
    if not candidates:
        raise RevenueStructureError(f"未找到“{label}”列")
    columns = "、".join(str(idx + 1) for idx in candidates)
    raise RevenueStructureError(f"“{label}”列匹配到多个位置（第{columns}列），请确认表头是否重复")


def detect_revenue_columns(
    df: pd.DataFrame,
    sheet_name: str,
    biz_level_override: int | None = None,
) -> RevenueColumns:
    header_row = _find_header_row(df)
    header_values = [df.iloc[header_row, col_idx] for col_idx in range(len(df.columns))]
    level_col = biz_level_override or REVENUE_BIZ_LEVEL_COL_BY_SHEET.get(sheet_name, 1)
    level_key = f"level_{level_col}"

    try:
        biz_col = _find_column(header_values, level_key)
    except RevenueStructureError:
        if 0 <= level_col < len(header_values):
            biz_col = level_col
        else:
            raise

    return RevenueColumns(
        header_row=header_row,
        contract_col=_find_column(header_values, "contract"),
        biz_col=biz_col,
        publish_1=_find_column(header_values, "publish_1"),
        publish_2=_find_column(header_values, "publish_2"),
        publish_3=_find_column(header_values, "publish_3"),
        publish_total=_find_column(header_values, "publish_total"),
        cost1=_find_column(header_values, "cost1"),
        cost2=_find_column(header_values, "cost2"),
        cost3=_find_column(header_values, "cost3"),
        rebate=_find_column(header_values, "rebate"),
    )


def revenue_values_from_row(row: Any, columns: RevenueColumns) -> Dict[str, float]:
    return {
        "rev_1": safe_num(row.iloc[columns.publish_1]) if columns.publish_1 < len(row) else 0.0,
        "rev_2": safe_num(row.iloc[columns.publish_2]) if columns.publish_2 < len(row) else 0.0,
        "rev_3": safe_num(row.iloc[columns.publish_3]) if columns.publish_3 < len(row) else 0.0,
        "rev_total": safe_num(row.iloc[columns.publish_total]) if columns.publish_total < len(row) else 0.0,
        "cost1": safe_num(row.iloc[columns.cost1]) if columns.cost1 < len(row) else 0.0,
        "cost2": safe_num(row.iloc[columns.cost2]) if columns.cost2 < len(row) else 0.0,
        "cost3": safe_num(row.iloc[columns.cost3]) if columns.cost3 < len(row) else 0.0,
        "rebate": safe_num(row.iloc[columns.rebate]) if columns.rebate < len(row) else 0.0,
    }


def is_revenue_total_row(row: Any, columns: RevenueColumns) -> bool:
    probe_cols = [columns.contract_col, 0, 1]
    seen = set()
    for col in probe_cols:
        if col in seen:
            continue
        seen.add(col)
        text = row_text_at(row, col)
        if text in {"合计", "小计"}:
            return True
    return False


def revenue_publish_for_month(values: Dict[str, float], month: int) -> float:
    if month == 1:
        return values["rev_1"]
    if month == 2:
        return values["rev_2"]
    if month == 3:
        return values["rev_3"]
    return values["rev_total"]


def revenue_ratio_for_month(values: Dict[str, float], month: int) -> float:
    total = values["rev_total"]
    if total <= 0:
        return 0.0
    return revenue_publish_for_month(values, month) / total


def revenue_month_amounts(values: Dict[str, float], month: int) -> Dict[str, float]:
    factor = 1.0 if month >= 4 else revenue_ratio_for_month(values, month)
    return {
        "publish": revenue_publish_for_month(values, month),
        REVENUE_COST_METRICS[0]: values["cost1"] * factor,
        REVENUE_COST_METRICS[1]: values["cost2"] * factor,
        REVENUE_COST_METRICS[2]: values["cost3"] * factor,
        REVENUE_REBATE_METRIC: values["rebate"] * factor,
    }


def revenue_group_source_panels(
    revenue_raw: Mapping[Tuple[str, str, str], Any],
    month: int,
) -> List[Dict[str, float | str]]:
    metric_key = revenue_publish_metric_for_month(month)
    panels: List[Dict[str, float | str]] = []
    for spec in REVENUE_BUSINESS_GROUPS:
        source_publish = 0.0
        source_cost = 0.0
        for sheet, biz in spec["pairs"]:
            source_publish += safe_num(revenue_raw.get((sheet, biz, metric_key), 0))
            for metric in REVENUE_COST_METRICS:
                source_cost += safe_num(revenue_raw.get((sheet, biz, metric), 0))
        panels.append(
            {
                "name": revenue_group_display_name(revenue_raw, str(spec["name"])),
                "sourcePublish": source_publish,
                "sourceCost": source_cost,
            }
        )
    return panels


def revenue_bottom_publish_from_detail(
    revenue_raw: Mapping[Tuple[str, str, str], Any],
    month: int,
) -> float:
    metric_key = revenue_publish_metric_for_month(month)
    return sum(
        safe_num(revenue_raw.get((sheet, "all", metric_key), 0))
        for sheet in REVENUE_SOURCE_SHEETS
    )
