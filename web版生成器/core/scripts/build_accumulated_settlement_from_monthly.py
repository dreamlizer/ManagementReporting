# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json
import re
from copy import copy
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Tuple

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from build_dept_by_month_from_final import (
    FINAL_SHEET_NAME as SOURCE_FINAL_SHEET_NAME,
    FormulaEvaluator,
    validate_final_sheet_structure,
)
from rule_constants import (
    FINAL_DATA_COLS,
    FINAL_DATA_ROWS,
    FINAL_GROSS_PROFIT_ROW,
    FINAL_GROUP_SUMMARY_COL,
    FINAL_HEADCOUNT_ROWS,
    FINAL_LABOR_COST_ROW,
    FINAL_PROFIT_ROW,
    FINAL_PUBLISH_ROW,
    FINAL_VISIBLE_MAX_COL,
    FINAL_VISIBLE_ROWS,
    PUBLISH_REPORT_COLUMN_WIDTHS as SHARED_PUBLISH_REPORT_COLUMN_WIDTHS,
    PUBLISH_REPORT_SHEET_NAME,
    PUBLISH_REPORT_TEN_THOUSAND_SOURCE_CELLS,
    REPORT_MONTHS,
)


TARGET_SHEET_NAME = "累计部门明细"
INTERMEDIATE_SHEET_NAME = "累计中间层来源与汇总"
ALL_MONTHS = REPORT_MONTHS
DATA_ROWS = FINAL_DATA_ROWS
DATA_COLS = FINAL_DATA_COLS  # B-AI
VISIBLE_ROWS = FINAL_VISIBLE_ROWS
VISIBLE_MAX_COL = FINAL_VISIBLE_MAX_COL  # AI
GROUP_SUMMARY_COL = FINAL_GROUP_SUMMARY_COL  # AI
PUBLISH_ROW = FINAL_PUBLISH_ROW
GROSS_PROFIT_ROW = FINAL_GROSS_PROFIT_ROW
LABOR_COST_ROW = FINAL_LABOR_COST_ROW
PROFIT_ROW = FINAL_PROFIT_ROW
HEADCOUNT_ROWS = set(FINAL_HEADCOUNT_ROWS)
MONTH_SECTION_START_ROW = 76
MONTH_SECTION_HEIGHT = 73
MONTH_SECTION_GAP = 1
PUBLISH_REPORT_SUM_PATTERN = re.compile(r"^=SUM\(C(\d+),E\1:H\1\)$")
PUBLISH_REPORT_INTERNAL_SETTLEMENT_PATTERN = re.compile(
    r"^=\(\(([^!]+![A-Z]+26)\+[^!]+![A-Z]+27\)\)/10000$"
)
PUBLISH_REPORT_COLUMN_WIDTHS = dict(SHARED_PUBLISH_REPORT_COLUMN_WIDTHS)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build accumulated settlement workbook from monthly settlement files.")
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--template", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--summary-json", action="store_true")
    for month in ALL_MONTHS:
        parser.add_argument(f"--month{month}")
    return parser.parse_args()


def unique_path(path: Path) -> Path:
    if not path.exists():
        return path
    stem, suffix = path.stem, path.suffix
    idx = 2
    while True:
        candidate = path.parent / f"{stem}_v{idx}{suffix}"
        if not candidate.exists():
            return candidate
        idx += 1


def numeric_or_none(value: Any) -> float | None:
    if isinstance(value, (int, float)):
        return float(value)
    return None


def quote_sheet_name(name: str) -> str:
    return "'" + name.replace("'", "''") + "'"


def copy_cell_appearance(source_cell: openpyxl.cell.cell.Cell, target_cell: openpyxl.cell.cell.Cell) -> None:
    if source_cell.has_style:
        target_cell.font = copy(source_cell.font)
        target_cell.fill = copy(source_cell.fill)
        target_cell.border = copy(source_cell.border)
        target_cell.alignment = copy(source_cell.alignment)
        target_cell.protection = copy(source_cell.protection)
        target_cell.number_format = source_cell.number_format


def copy_column_layout(
    ws_source: openpyxl.worksheet.worksheet.Worksheet,
    ws_target: openpyxl.worksheet.worksheet.Worksheet,
) -> None:
    ws_target.sheet_view.showGridLines = ws_source.sheet_view.showGridLines
    ws_target.sheet_format.defaultRowHeight = ws_source.sheet_format.defaultRowHeight
    ws_target.sheet_format.defaultColWidth = ws_source.sheet_format.defaultColWidth

    for col_idx in range(1, VISIBLE_MAX_COL + 1):
        key = get_column_letter(col_idx)
        source_dim = ws_source.column_dimensions[key]
        target_dim = ws_target.column_dimensions[key]
        target_dim.width = source_dim.width
        target_dim.hidden = source_dim.hidden
        target_dim.bestFit = source_dim.bestFit
        target_dim.outlineLevel = source_dim.outlineLevel
        target_dim.collapsed = source_dim.collapsed


def copy_rows_with_values(
    ws_source: openpyxl.worksheet.worksheet.Worksheet,
    ws_target: openpyxl.worksheet.worksheet.Worksheet,
    source_rows: range,
    target_row_offset: int,
) -> None:
    for row in source_rows:
        target_row = row + target_row_offset
        source_dim = ws_source.row_dimensions[row]
        target_dim = ws_target.row_dimensions[target_row]
        target_dim.height = source_dim.height
        target_dim.hidden = source_dim.hidden
        target_dim.outlineLevel = source_dim.outlineLevel
        target_dim.collapsed = source_dim.collapsed

        for col in range(1, VISIBLE_MAX_COL + 1):
            source_cell = ws_source.cell(row, col)
            target_cell = ws_target.cell(target_row, col)
            target_cell.value = source_cell.value
            copy_cell_appearance(source_cell, target_cell)


def copy_merged_ranges(
    ws_source: openpyxl.worksheet.worksheet.Worksheet,
    ws_target: openpyxl.worksheet.worksheet.Worksheet,
    min_row: int,
    max_row: int,
    row_offset: int,
) -> None:
    for merged_range in ws_source.merged_cells.ranges:
        if merged_range.min_row < min_row or merged_range.max_row > max_row:
            continue
        if merged_range.max_col > VISIBLE_MAX_COL:
            continue
        start = f"{get_column_letter(merged_range.min_col)}{merged_range.min_row + row_offset}"
        end = f"{get_column_letter(merged_range.max_col)}{merged_range.max_row + row_offset}"
        ws_target.merge_cells(f"{start}:{end}")


def month_section_start(index: int) -> int:
    return MONTH_SECTION_START_ROW + index * (MONTH_SECTION_HEIGHT + MONTH_SECTION_GAP)


def month_section_cell_row(section_start_row: int, template_row: int) -> int:
    return section_start_row + template_row - 1


def build_rollup_formula(refs: List[str], is_headcount: bool) -> str:
    if not refs:
        return "0"
    if not is_headcount:
        return f"=SUM({','.join(refs)})"

    count_expr = "+".join([f'COUNTIF({ref},"<>0")' for ref in refs])
    return f"=IFERROR(SUM({','.join(refs)})/({count_expr}),0)"


def write_section_title(
    ws: openpyxl.worksheet.worksheet.Worksheet,
    row: int,
    title: str,
    note: str,
) -> None:
    end_col = get_column_letter(VISIBLE_MAX_COL)
    ws.merge_cells(f"A{row}:{end_col}{row}")
    ws.merge_cells(f"A{row + 1}:{end_col}{row + 1}")

    title_cell = ws.cell(row, 1)
    title_cell.value = title
    title_cell.font = Font(name="Microsoft YaHei", size=13, bold=True, color="1F4E79")
    title_cell.fill = PatternFill("solid", fgColor="EAF2FB")
    title_cell.alignment = Alignment(horizontal="left", vertical="center")

    note_cell = ws.cell(row + 1, 1)
    note_cell.value = note
    note_cell.font = Font(name="Microsoft YaHei", size=9, color="52606D")
    note_cell.fill = PatternFill("solid", fgColor="F8FBFE")
    note_cell.alignment = Alignment(horizontal="left", vertical="center")

    ws.row_dimensions[row].height = 24
    ws.row_dimensions[row + 1].height = 18


def load_month_matrix(path: Path) -> Dict[Tuple[int, int], float | None]:
    wb = openpyxl.load_workbook(path, data_only=False)
    if SOURCE_FINAL_SHEET_NAME not in wb.sheetnames:
        wb.close()
        raise RuntimeError(f"{path.name} 缺少“{SOURCE_FINAL_SHEET_NAME}”工作表，无法按累计决算规则生成。")

    validate_final_sheet_structure(path, wb[SOURCE_FINAL_SHEET_NAME])
    evaluator = FormulaEvaluator(wb)
    matrix: Dict[Tuple[int, int], float | None] = {}
    for row in DATA_ROWS:
        for col in DATA_COLS:
            matrix[(row, col)] = numeric_or_none(evaluator.get_value(SOURCE_FINAL_SHEET_NAME, row, col))
    wb.close()
    return matrix


def build_intermediate_sheet(
    wb_out: openpyxl.Workbook,
    ws_template: openpyxl.worksheet.worksheet.Worksheet,
    month_matrices: Dict[int, Dict[Tuple[int, int], float | None]],
    month_file_names: Dict[int, str],
    year: int,
) -> tuple[openpyxl.worksheet.worksheet.Worksheet, int, int]:
    if INTERMEDIATE_SHEET_NAME in wb_out.sheetnames:
        wb_out.remove(wb_out[INTERMEDIATE_SHEET_NAME])

    ws_mid = wb_out.create_sheet(INTERMEDIATE_SHEET_NAME, 1)
    copy_column_layout(ws_template, ws_mid)
    copy_rows_with_values(ws_template, ws_mid, range(1, 74), 0)
    copy_merged_ranges(ws_template, ws_mid, 1, 73, 0)
    ws_mid.freeze_panes = "B6"

    ordered_months = sorted(month_matrices)
    linked_sum_cells = 0
    linked_avg_cells = 0

    for row in DATA_ROWS:
        for col in DATA_COLS:
            template_cell = ws_template.cell(row, col)
            if template_cell.value is not None:
                continue

            refs = [
                f"{get_column_letter(col)}{month_section_cell_row(month_section_start(index), row)}"
                for index, month in enumerate(ordered_months)
            ]
            ws_mid.cell(row, col).value = build_rollup_formula(refs, row in HEADCOUNT_ROWS)
            if row in HEADCOUNT_ROWS:
                linked_avg_cells += 1
            else:
                linked_sum_cells += 1

    for index, month in enumerate(ordered_months):
        section_start = month_section_start(index)
        write_section_title(
            ws_mid,
            section_start,
            f"{year}年{month:02d}月中间层来源区",
            f"来源：{month_file_names[month]} / {SOURCE_FINAL_SHEET_NAME}",
        )
        row_offset = section_start - 1
        copy_rows_with_values(ws_template, ws_mid, VISIBLE_ROWS, row_offset)
        copy_merged_ranges(ws_template, ws_mid, 3, 73, row_offset)

        matrix = month_matrices[month]
        for row in DATA_ROWS:
            target_row = month_section_cell_row(section_start, row)
            for col in DATA_COLS:
                ws_mid.cell(target_row, col).value = matrix[(row, col)]

    return ws_mid, linked_sum_cells, linked_avg_cells


def link_target_sheet(
    ws_out: openpyxl.worksheet.worksheet.Worksheet,
    ws_template: openpyxl.worksheet.worksheet.Worksheet,
) -> int:
    linked_cells = 0
    sheet_ref = quote_sheet_name(INTERMEDIATE_SHEET_NAME)

    for row in DATA_ROWS:
        for col in DATA_COLS:
            template_cell = ws_template.cell(row, col)
            if template_cell.value is not None:
                continue

            ws_out.cell(row, col).value = f"={sheet_ref}!{get_column_letter(col)}{row}"
            linked_cells += 1

    return linked_cells


def normalize_publish_report_formulas(wb: openpyxl.Workbook) -> int:
    if PUBLISH_REPORT_SHEET_NAME not in wb.sheetnames:
        return 0

    ws = wb[PUBLISH_REPORT_SHEET_NAME]
    fixed_cells = 0
    for row in ws.iter_rows():
        for cell in row:
            if not isinstance(cell.value, str):
                continue
            match = PUBLISH_REPORT_SUM_PATTERN.match(cell.value)
            if not match:
                continue
            row_num = match.group(1)
            cell.value = f"=SUM(C{row_num}:H{row_num})"
            fixed_cells += 1

    return fixed_cells


def normalize_publish_report_layout(wb: openpyxl.Workbook) -> int:
    if PUBLISH_REPORT_SHEET_NAME not in wb.sheetnames:
        return 0

    ws = wb[PUBLISH_REPORT_SHEET_NAME]
    resized_cols = 0
    for col_key, width in PUBLISH_REPORT_COLUMN_WIDTHS.items():
        dim = ws.column_dimensions[col_key]
        current_width = dim.width or 0
        if current_width >= width:
            continue
        dim.width = width
        resized_cols += 1

    return resized_cols


def normalize_publish_report_units(wb: openpyxl.Workbook) -> int:
    if PUBLISH_REPORT_SHEET_NAME not in wb.sheetnames:
        return 0

    ws = wb[PUBLISH_REPORT_SHEET_NAME]
    fixed_cells = 0
    for cell_ref in PUBLISH_REPORT_TEN_THOUSAND_SOURCE_CELLS:
        cell = ws[cell_ref]
        if not isinstance(cell.value, str):
            continue
        if "/10000" in cell.value:
            continue
        if "简表!" not in cell.value:
            continue
        formula_body = cell.value[1:] if cell.value.startswith("=") else cell.value
        cell.value = f"=({formula_body})/10000"
        fixed_cells += 1

    return fixed_cells


def normalize_publish_report_internal_settlement(wb: openpyxl.Workbook) -> int:
    if PUBLISH_REPORT_SHEET_NAME not in wb.sheetnames:
        return 0

    ws = wb[PUBLISH_REPORT_SHEET_NAME]
    fixed_cells = 0
    for cell in ws[25]:
        if not isinstance(cell.value, str):
            continue
        match = PUBLISH_REPORT_INTERNAL_SETTLEMENT_PATTERN.match(cell.value)
        if not match:
            continue
        cell.value = f"=({match.group(1)})/10000"
        fixed_cells += 1

    return fixed_cells


def extract_overview_metrics(wb: openpyxl.Workbook) -> Dict[str, float]:
    evaluator = FormulaEvaluator(wb)

    def read_metric(row: int) -> float:
        value = numeric_or_none(evaluator.get_value(TARGET_SHEET_NAME, row, GROUP_SUMMARY_COL))
        return value if value is not None else 0.0

    return {
        "publishAmount": read_metric(PUBLISH_ROW),
        "grossProfit": read_metric(GROSS_PROFIT_ROW),
        "laborCostSubtotal": read_metric(LABOR_COST_ROW),
        "profit": read_metric(PROFIT_ROW),
    }


def build_summary(
    output_path: Path,
    months: List[int],
    overview: Dict[str, float],
    linked_sum_cells: int,
    linked_avg_cells: int,
    linked_target_cells: int,
    normalized_publish_formula_cells: int,
    normalized_publish_layout_cols: int,
    normalized_publish_unit_cells: int,
    normalized_publish_internal_settlement_cells: int,
) -> Dict[str, Any]:
    month_text = "、".join(f"{month}月" for month in months)
    notes = [
        f"累计范围：{month_text}",
        "严格读取月度决算的“终”工作表，不回退到“部门明细”中间页。",
        f"新增《{INTERMEDIATE_SHEET_NAME}》工作表：顶部为累计汇总区，下方为逐月中间层来源区。",
        "累计部门明细的金额输入格直接链接中间层顶部汇总区；模板原有公式继续保留。",
        "普通金额项按各月来源区求和，人头相关行按非零月份平均。",
    ]
    return {
        "generatedFile": output_path.name,
        "generatedAt": datetime.now().isoformat(),
        "months": months,
        "overview": overview,
        "filledCells": linked_sum_cells,
        "averagedHeadcountCells": linked_avg_cells,
        "preservedTemplateCells": linked_target_cells,
        "normalizedPublishReportFormulaCells": normalized_publish_formula_cells,
        "normalizedPublishReportLayoutColumns": normalized_publish_layout_cols,
        "normalizedPublishReportUnitCells": normalized_publish_unit_cells,
        "normalizedPublishReportInternalSettlementCells": normalized_publish_internal_settlement_cells,
        "notes": notes,
    }


def main() -> None:
    args = parse_args()
    template_path = Path(args.template)
    if not template_path.exists():
        raise FileNotFoundError(f"template not found: {template_path}")

    output_path = Path(args.output)
    if output_path.exists():
        output_path = unique_path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    provided_files = {month: getattr(args, f"month{month}") for month in ALL_MONTHS}
    provided_months = [month for month, file_path in provided_files.items() if file_path]
    if not provided_months:
        raise RuntimeError("请至少上传 1 个月度决算文件。")

    month_matrices = {
        month: load_month_matrix(Path(file_path))
        for month, file_path in provided_files.items()
        if file_path
    }
    month_file_names = {
        month: Path(file_path).name
        for month, file_path in provided_files.items()
        if file_path
    }

    wb_out = openpyxl.load_workbook(template_path)
    if TARGET_SHEET_NAME not in wb_out.sheetnames:
        raise RuntimeError(f"模板缺少“{TARGET_SHEET_NAME}”工作表。")

    ws_out = wb_out[TARGET_SHEET_NAME]
    ws_template = wb_out[TARGET_SHEET_NAME]
    wb_out.calculation.calcMode = "auto"
    wb_out.calculation.fullCalcOnLoad = True
    wb_out.calculation.forceFullCalc = True

    _, linked_sum_cells, linked_avg_cells = build_intermediate_sheet(
        wb_out,
        ws_template,
        month_matrices,
        month_file_names,
        args.year,
    )
    if INTERMEDIATE_SHEET_NAME in wb_out.sheetnames:
        wb_out.active = wb_out.sheetnames.index(INTERMEDIATE_SHEET_NAME)
    linked_target_cells = link_target_sheet(ws_out, ws_template)
    normalized_publish_formula_cells = normalize_publish_report_formulas(wb_out)
    normalized_publish_layout_cols = normalize_publish_report_layout(wb_out)
    normalized_publish_unit_cells = normalize_publish_report_units(wb_out)
    normalized_publish_internal_settlement_cells = normalize_publish_report_internal_settlement(wb_out)
    overview = extract_overview_metrics(wb_out)

    wb_out.save(output_path)
    wb_out.close()

    if args.summary_json:
        summary = build_summary(
            output_path,
            provided_months,
            overview,
            linked_sum_cells,
            linked_avg_cells,
            linked_target_cells,
            normalized_publish_formula_cells,
            normalized_publish_layout_cols,
            normalized_publish_unit_cells,
            normalized_publish_internal_settlement_cells,
        )
        print("SUMMARY_JSON:" + json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()
