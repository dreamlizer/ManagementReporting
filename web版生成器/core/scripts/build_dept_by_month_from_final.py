# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json
import re
import zipfile
from copy import copy
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Tuple

import openpyxl
from openpyxl.utils.exceptions import InvalidFileException
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import column_index_from_string, get_column_letter


FINAL_SHEET_NAME = "终"
DETAIL_SHEET_NAME = "部门明细"
ADJUST_SHEET_NAME = "调整"
DATA_ROWS = range(6, 74)
ALL_MONTHS = tuple(range(1, 13))
MONTH_TO_TARGET_COL = {
    1: 2,   # B
    2: 3,   # C
    3: 4,   # D
    4: 6,   # F
    5: 7,   # G
    6: 8,   # H
    7: 10,  # J
    8: 11,  # K
    9: 12,  # L
    10: 14, # N
    11: 15, # O
    12: 16, # P
}
DISPLAY_SHEET_ORDER = [
    "泡泡网",
    "IT168",
    "流量事业部",
    "平台营销",
    "MCN业务部",
    "科技合计",
    "UX",
    "ITPUB",
    "职能部门",
    "公司层面",
    "集团",
]
DISPLAY_SHEET_INDEX = {name: idx for idx, name in enumerate(DISPLAY_SHEET_ORDER)}
TECH_DETAIL_SHEETS = ["泡泡网", "IT168", "流量事业部", "平台营销", "MCN业务部"]
GROUP_COMPONENT_SHEETS = ["科技合计", "UX", "ITPUB", "职能部门", "公司层面"]
SHEET_TO_SOURCE_COL: Dict[str, int] = {
    "泡泡网": 5,      # E
    "IT168": 9,      # I
    "流量事业部": 10,  # J
    "平台营销": 14,    # N
    "MCN业务部": 18,  # R
    "科技合计": 19,   # S
    "UX": 22,        # V
    "ITPUB": 26,     # Z
    "职能部门": 33,  # AG
    "公司层面": 34,  # AH
    "集团": 35,      # AI
}
GROUP_ROLLUP_NOTE = "集团口径 = 科技合计 + UX + ITPUB + 职能部门 + 公司层面；科技合计已包含泡泡网、IT168、流量事业部、平台营销、MCN业务部，所以不能把整张明细表所有行直接再相加一次。"
KEY_ROWS = {
    6: "发布额",
    21: "毛利",
    35: "人力成本小计",
    56: "运营费用合计",
    63: "利润",
}
FINAL_REQUIRED_ROW_LABELS = {
    **KEY_ROWS,
    65: "正式员工人数",
    66: "实习生人数",
    67: "外包/兼职人数",
    68: "分摊人数",
}
FINAL_SOURCE_LABEL_HINTS = {
    "泡泡网": ("泡泡",),
    "IT168": ("IT168",),
    "流量事业部": ("流量事业部",),
    "平台营销": ("平台营销",),
    "MCN业务部": ("MCN",),
    "科技合计": ("科技合计",),
    "UX": ("UX",),
    "ITPUB": ("ITPUB",),
    "职能部门": ("职能",),
    "公司层面": ("公司层面",),
    "集团": ("合计", "集团"),
}
PROFIT_ROW = 63
SNAPSHOT_RECON_SHEET_NAME = "终快照纵向核对"
QUOTED_REF_RE = re.compile(r"'(?:[^']|'')+'!\$?[A-Z]{1,3}\$?\d+")
UNQUOTED_REF_RE = re.compile(r"[^'!+\-*/^(),:<>=\s]+!\$?[A-Z]{1,3}\$?\d+")
CELL_REF_RE = re.compile(r"\$?[A-Z]{1,3}\$?\d+")
NUMBER_RE = re.compile(r"\d+(?:\.\d+)?")
NAME_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


@dataclass(frozen=True)
class RangeRef:
    sheet_name: str
    start_row: int
    start_col: int
    end_row: int
    end_col: int


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Build dept-by-month workbook from adjusted monthly settlement final sheets."
    )
    parser.add_argument("--year", type=int, required=True)
    for month in ALL_MONTHS:
        parser.add_argument(f"--month{month}")
    parser.add_argument("--template", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--summary-json", action="store_true")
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


def status_from_counts(mismatch_count: int, copied_cells: int, formula_cells: int) -> str:
    if mismatch_count > 0:
        return "warn"
    if copied_cells > 0 or formula_cells > 0:
        return "pass"
    return "pending"


def is_formula_cell(ws: openpyxl.worksheet.worksheet.Worksheet, row: int, col: int) -> bool:
    value = ws.cell(row, col).value
    return isinstance(value, str) and value.startswith("=")


def numeric_or_zero(value: object) -> float:
    return float(value) if isinstance(value, (int, float)) else 0.0


def format_with_zero_dash(number_format: str) -> str:
    if not number_format or number_format == "General" or "@" in number_format:
        return number_format

    parts = number_format.split(";")
    if len(parts) == 1:
        positive = parts[0]
        negative = f"[Red]({positive})"
        parts = [positive, negative, "-"]
    elif len(parts) == 2:
        parts = [parts[0], parts[1], "-"]
    else:
        parts[2] = "-"
    return ";".join(parts)


def apply_zero_dash_formats(ws: openpyxl.worksheet.worksheet.Worksheet) -> None:
    for row in ws.iter_rows():
        for cell in row:
            cell.number_format = format_with_zero_dash(cell.number_format)


def find_source_label(ws_formula: openpyxl.worksheet.worksheet.Worksheet, col: int) -> str:
    group = ""
    for cursor in range(col, 0, -1):
        value = ws_formula.cell(4, cursor).value
        if value not in (None, ""):
            group = str(value).strip()
            break
    detail = str(ws_formula.cell(5, col).value or "").strip()
    if group and detail:
        return f"{group} / {detail}"
    return group or detail or get_column_letter(col)


def normalize_label(value: object) -> str:
    return re.sub(r"\s+", "", str(value or "").strip())


def validate_final_sheet_structure(path: Path, ws_formula: openpyxl.worksheet.worksheet.Worksheet) -> None:
    errors: List[str] = []
    if ws_formula.max_row < max(DATA_ROWS) or ws_formula.max_column < max(SHEET_TO_SOURCE_COL.values()):
        errors.append(
            f"表格尺寸不足（当前 {ws_formula.max_row} 行 x {ws_formula.max_column} 列，至少需要 73 行 x AI 列）"
        )

    for row, expected in FINAL_REQUIRED_ROW_LABELS.items():
        actual = normalize_label(ws_formula.cell(row, 1).value)
        if expected not in actual:
            errors.append(f"A{row} 应为“{expected}”，当前为“{actual or '空'}”")

    for sheet_name, col in SHEET_TO_SOURCE_COL.items():
        source_label = normalize_label(find_source_label(ws_formula, col)).upper()
        hints = FINAL_SOURCE_LABEL_HINTS.get(sheet_name, (sheet_name,))
        if not any(normalize_label(hint).upper() in source_label for hint in hints):
            errors.append(f"{get_column_letter(col)}列应对应“{sheet_name}”，当前识别为“{find_source_label(ws_formula, col)}”")

    if errors:
        detail = "；".join(errors[:6])
        more = f"；另有 {len(errors) - 6} 项异常" if len(errors) > 6 else ""
        raise RuntimeError(
            f"{path.name} 的“{FINAL_SHEET_NAME}”工作表结构无法识别：{detail}{more}。"
            "请确认上传的是第一阶段生成的正式月度决算文件，且没有在“终”表插入、删除或移动关键行列。"
        )


def inspect_formula_cache_status(
    ws_data: openpyxl.worksheet.worksheet.Worksheet,
    ws_formula: openpyxl.worksheet.worksheet.Worksheet,
) -> Dict[str, float]:
    probe_rows = [6, 9, 10, 11, 12, 21, 35, 56, 63, 64, 65, 66, 67]
    formula_cells = 0
    missing_cache = 0
    for col in SHEET_TO_SOURCE_COL.values():
        for row in probe_rows:
            formula_value = ws_formula.cell(row, col).value
            if isinstance(formula_value, str) and formula_value.startswith("="):
                formula_cells += 1
                if ws_data.cell(row, col).value is None:
                    missing_cache += 1
    missing_ratio = (missing_cache / formula_cells) if formula_cells else 0.0
    return {
        "formulaCells": float(formula_cells),
        "missingCache": float(missing_cache),
        "missingRatio": float(missing_ratio),
    }


class FormulaEvaluator:
    def __init__(self, wb: openpyxl.Workbook):
        self.wb = wb
        self.cache: Dict[Tuple[str, int, int], Any] = {}
        self.in_progress: set[Tuple[str, int, int]] = set()

    def get_value(self, sheet_name: str, row: int, col: int) -> Any:
        key = (sheet_name, row, col)
        if key in self.cache:
            return self.cache[key]
        if key in self.in_progress:
            fallback = self.resolve_circular_fallback(sheet_name, row, col)
            if fallback is not None:
                return fallback
            raise RuntimeError(f"检测到循环引用：{sheet_name}!{get_column_letter(col)}{row}")

        self.in_progress.add(key)
        try:
            cell = self.wb[sheet_name].cell(row, col)
            raw_value = cell.value
            if isinstance(raw_value, str) and raw_value.startswith("="):
                result = self.evaluate_formula(raw_value[1:], sheet_name)
            else:
                result = raw_value
            self.cache[key] = result
            return result
        finally:
            self.in_progress.discard(key)

    def resolve_circular_fallback(self, sheet_name: str, row: int, col: int) -> Any:
        if sheet_name != FINAL_SHEET_NAME:
            return None

        total = 0.0
        used = False
        for candidate_sheet in (DETAIL_SHEET_NAME, ADJUST_SHEET_NAME):
            if candidate_sheet not in self.wb.sheetnames:
                continue
            candidate_key = (candidate_sheet, row, col)
            if candidate_key in self.in_progress:
                continue
            total += self.get_numeric(candidate_sheet, row, col)
            used = True
        return total if used else None

    def get_numeric(self, sheet_name: str, row: int, col: int) -> float:
        return numeric_or_zero(self.get_value(sheet_name, row, col))

    def get_range_sum(self, range_ref: RangeRef) -> float:
        total = 0.0
        for row in range(range_ref.start_row, range_ref.end_row + 1):
            for col in range(range_ref.start_col, range_ref.end_col + 1):
                total += self.get_numeric(range_ref.sheet_name, row, col)
        return total

    def resolve_ref(self, ref: str, current_sheet: str) -> Tuple[str, int, int]:
        sheet_name = current_sheet
        cell_ref = ref
        if "!" in ref:
            sheet_part, cell_ref = ref.split("!", 1)
            if sheet_part.startswith("'") and sheet_part.endswith("'"):
                sheet_part = sheet_part[1:-1].replace("''", "'")
            sheet_name = sheet_part
        cell_ref = cell_ref.replace("$", "")
        matched = re.fullmatch(r"([A-Z]{1,3})(\d+)", cell_ref)
        if not matched:
            raise RuntimeError(f"无法解析单元格引用：{ref}")
        col = column_index_from_string(matched.group(1))
        row = int(matched.group(2))
        return sheet_name, row, col

    def evaluate_formula(self, formula: str, current_sheet: str) -> Any:
        parser = FormulaParser(self, self.tokenize(formula), current_sheet)
        return parser.parse()

    def tokenize(self, formula: str) -> List[Tuple[str, Any]]:
        tokens: List[Tuple[str, Any]] = []
        idx = 0
        while idx < len(formula):
            char = formula[idx]
            if char.isspace():
                idx += 1
                continue

            for kind, literal in (
                ("NE", "<>"),
                ("GE", ">="),
                ("LE", "<="),
            ):
                if formula.startswith(literal, idx):
                    tokens.append((kind, literal))
                    idx += len(literal)
                    break
            else:
                if char in "+-*/^(),:<>=":
                    kind = {
                        "+": "PLUS",
                        "-": "MINUS",
                        "*": "MUL",
                        "/": "DIV",
                        "^": "POW",
                        "(": "LPAREN",
                        ")": "RPAREN",
                        ",": "COMMA",
                        ":": "COLON",
                        "<": "LT",
                        ">": "GT",
                        "=": "EQ",
                    }[char]
                    tokens.append((kind, char))
                    idx += 1
                    continue

                matched = None
                for regex in (QUOTED_REF_RE, UNQUOTED_REF_RE, CELL_REF_RE):
                    matched = regex.match(formula, idx)
                    if matched:
                        tokens.append(("REF", matched.group(0)))
                        idx = matched.end()
                        break
                if matched:
                    continue

                matched = NUMBER_RE.match(formula, idx)
                if matched:
                    value = float(matched.group(0))
                    idx = matched.end()
                    if idx < len(formula) and formula[idx] == "%":
                        value /= 100.0
                        idx += 1
                    tokens.append(("NUMBER", value))
                    continue

                matched = NAME_RE.match(formula, idx)
                if matched:
                    tokens.append(("NAME", matched.group(0).upper()))
                    idx = matched.end()
                    continue

                raise RuntimeError(f"暂不支持的公式片段：{formula[idx:idx+20]}")
        return tokens

    @staticmethod
    def is_truthy(value: Any) -> bool:
        if value is None:
            return False
        if isinstance(value, bool):
            return value
        if isinstance(value, (int, float)):
            return value != 0
        return str(value).strip() != ""


class FormulaParser:
    def __init__(self, evaluator: FormulaEvaluator, tokens: List[Tuple[str, Any]], current_sheet: str):
        self.evaluator = evaluator
        self.tokens = tokens
        self.current_sheet = current_sheet
        self.idx = 0

    def parse(self) -> Any:
        value = self.parse_comparison()
        if self.idx != len(self.tokens):
            raise RuntimeError(f"公式未完整解析，剩余 token={self.tokens[self.idx:]}")
        return value

    def peek(self) -> Tuple[str, Any]:
        if self.idx >= len(self.tokens):
            return ("EOF", None)
        return self.tokens[self.idx]

    def consume(self, expected_kind: str | None = None) -> Tuple[str, Any]:
        token = self.peek()
        if expected_kind and token[0] != expected_kind:
            raise RuntimeError(f"期望 {expected_kind}，实际 {token[0]}")
        self.idx += 1
        return token

    def parse_comparison(self) -> Any:
        left = self.parse_additive()
        token_kind = self.peek()[0]
        if token_kind in {"EQ", "NE", "GT", "LT", "GE", "LE"}:
            op = self.consume()[0]
            right = self.parse_additive()
            left_value = numeric_or_zero(left) if left is None or isinstance(left, (int, float, bool)) else left
            right_value = numeric_or_zero(right) if right is None or isinstance(right, (int, float, bool)) else right
            return {
                "EQ": left_value == right_value,
                "NE": left_value != right_value,
                "GT": left_value > right_value,
                "LT": left_value < right_value,
                "GE": left_value >= right_value,
                "LE": left_value <= right_value,
            }[op]
        return left

    def parse_additive(self) -> Any:
        value = self.parse_term()
        while self.peek()[0] in {"PLUS", "MINUS"}:
            op = self.consume()[0]
            right = self.parse_term()
            if isinstance(value, RangeRef) or isinstance(right, RangeRef):
                raise RuntimeError("区间引用不能直接参与加减运算。")
            if op == "PLUS":
                value = numeric_or_zero(value) + numeric_or_zero(right)
            else:
                value = numeric_or_zero(value) - numeric_or_zero(right)
        return value

    def parse_term(self) -> Any:
        value = self.parse_power()
        while self.peek()[0] in {"MUL", "DIV"}:
            op = self.consume()[0]
            right = self.parse_power()
            if isinstance(value, RangeRef) or isinstance(right, RangeRef):
                raise RuntimeError("区间引用不能直接参与乘除运算。")
            left_num = numeric_or_zero(value)
            right_num = numeric_or_zero(right)
            if op == "MUL":
                value = left_num * right_num
            else:
                value = None if right_num == 0 else left_num / right_num
        return value

    def parse_power(self) -> Any:
        value = self.parse_unary()
        while self.peek()[0] == "POW":
            self.consume("POW")
            right = self.parse_unary()
            if isinstance(value, RangeRef) or isinstance(right, RangeRef):
                raise RuntimeError("区间引用不能直接参与乘方运算。")
            value = numeric_or_zero(value) ** numeric_or_zero(right)
        return value

    def parse_unary(self) -> Any:
        token_kind = self.peek()[0]
        if token_kind == "PLUS":
            self.consume("PLUS")
            return numeric_or_zero(self.parse_unary())
        if token_kind == "MINUS":
            self.consume("MINUS")
            return -numeric_or_zero(self.parse_unary())
        return self.parse_primary()

    def parse_primary(self) -> Any:
        token_kind, token_value = self.peek()
        if token_kind == "NUMBER":
            self.consume("NUMBER")
            return token_value
        if token_kind == "REF":
            self.consume("REF")
            sheet_name, row, col = self.evaluator.resolve_ref(str(token_value), self.current_sheet)
            if self.peek()[0] == "COLON":
                self.consume("COLON")
                _, next_ref = self.consume("REF")
                end_sheet, end_row, end_col = self.evaluator.resolve_ref(str(next_ref), self.current_sheet)
                if end_sheet != sheet_name:
                    raise RuntimeError(f"暂不支持跨工作表区间：{token_value}:{next_ref}")
                start_row, end_row = sorted((row, end_row))
                start_col, end_col = sorted((col, end_col))
                return RangeRef(sheet_name, start_row, start_col, end_row, end_col)
            return self.evaluator.get_value(sheet_name, row, col)
        if token_kind == "NAME":
            function_name = str(token_value)
            self.consume("NAME")
            self.consume("LPAREN")
            args: List[Any] = []
            if self.peek()[0] != "RPAREN":
                while True:
                    if self.peek()[0] in {"COMMA", "RPAREN"}:
                        args.append(None)
                    else:
                        args.append(self.parse_comparison())
                    if self.peek()[0] == "COMMA":
                        self.consume("COMMA")
                        continue
                    break
            self.consume("RPAREN")
            return self.evaluate_function(function_name, args)
        if token_kind == "LPAREN":
            self.consume("LPAREN")
            value = self.parse_comparison()
            self.consume("RPAREN")
            return value
        raise RuntimeError(f"无法解析公式 token：{self.peek()}")

    def evaluate_function(self, function_name: str, args: List[Any]) -> Any:
        if function_name == "SUM":
            total = 0.0
            for arg in args:
                if isinstance(arg, RangeRef):
                    total += self.evaluator.get_range_sum(arg)
                else:
                    total += numeric_or_zero(arg)
            return total
        if function_name == "IF":
            condition = args[0] if args else None
            if self.evaluator.is_truthy(condition):
                return args[1] if len(args) > 1 else None
            return args[2] if len(args) > 2 else None
        raise RuntimeError(f"暂不支持的 Excel 函数：{function_name}")


def load_source(file_path: str, month: int) -> Dict[str, object]:
    path = Path(file_path)
    suffix = path.suffix.lower()
    if suffix == ".xls":
        raise RuntimeError(f"{path.name} 是 .xls 格式。当前后处理阶段只支持 .xlsx / .xlsm，请先另存为 .xlsx 后再上传。")
    if suffix in {".xlsx", ".xlsm", ".xltx", ".xltm"} and not zipfile.is_zipfile(path):
        raise RuntimeError(
            f"{path.name} 不是有效的 Excel 工作簿。请确认上传的是已保存完成的正式月度决算文件，而不是空文件、临时文件或错误格式文件。"
        )

    try:
        wb_data = openpyxl.load_workbook(path, data_only=True)
        wb_formula = openpyxl.load_workbook(path, data_only=False)
    except (zipfile.BadZipFile, InvalidFileException, OSError) as exc:
        raise RuntimeError(
            f"{path.name} 不是有效的 Excel 工作簿。请确认上传的是已保存完成的正式月度决算文件，而不是空文件、临时文件或错误格式文件。"
        ) from exc

    if FINAL_SHEET_NAME not in wb_data.sheetnames or FINAL_SHEET_NAME not in wb_formula.sheetnames:
        wb_data.close()
        wb_formula.close()
        raise RuntimeError(f"{path.name} 缺少“{FINAL_SHEET_NAME}”工作表，无法进入分部门分月阶段。")
    ws_data = wb_data[FINAL_SHEET_NAME]
    ws_formula = wb_formula[FINAL_SHEET_NAME]
    validate_final_sheet_structure(path, ws_formula)
    cache_status = inspect_formula_cache_status(ws_data, ws_formula)
    return {
        "month": month,
        "path": path,
        "wb_data": wb_data,
        "wb_formula": wb_formula,
        "ws_data": ws_data,
        "ws_formula": ws_formula,
        "cache_status": cache_status,
        "evaluator": FormulaEvaluator(wb_formula),
    }


def get_source_numeric(source: Dict[str, object], row: int, col: int) -> float:
    ws_data = source["ws_data"]
    cached_value = ws_data.cell(row, col).value
    if isinstance(cached_value, (int, float)):
        return float(cached_value)
    evaluator = source["evaluator"]
    return evaluator.get_numeric(FINAL_SHEET_NAME, row, col)


def get_source_value(source: Dict[str, object], sheet_name: str, row: int, col: int) -> Any:
    wb_data = source["wb_data"]
    wb_formula = source["wb_formula"]
    if sheet_name not in wb_data.sheetnames or sheet_name not in wb_formula.sheetnames:
        return None

    cached_value = wb_data[sheet_name].cell(row, col).value
    if cached_value is not None:
        return cached_value

    raw_value = wb_formula[sheet_name].cell(row, col).value
    if isinstance(raw_value, str) and raw_value.startswith("="):
        evaluator = source["evaluator"]
        return evaluator.get_value(sheet_name, row, col)
    return raw_value


def quote_sheet_name(sheet_name: str) -> str:
    escaped = sheet_name.replace("'", "''")
    return f"'{escaped}'"


def ref_formula(sheet_name: str, row: int, col: int) -> str:
    return f"={quote_sheet_name(sheet_name)}!{get_column_letter(col)}{row}"


def sum_ref_formula(sheet_names: List[str], row: int, col: int) -> str:
    refs = ",".join(f"{quote_sheet_name(sheet_name)}!{get_column_letter(col)}{row}" for sheet_name in sheet_names)
    return f"=SUM({refs})"


def formula_link_mode(target_sheet: str) -> str:
    if target_sheet == "科技合计":
        return "科技明细汇总链接"
    if target_sheet == "集团":
        return "集团汇总链接"
    return "终快照链接"


def target_cell_formula(
    month: int,
    target_sheet: str,
    row: int,
    target_col: int,
    source_col: int,
) -> str:
    if target_sheet == "科技合计":
        return sum_ref_formula(TECH_DETAIL_SHEETS, row, target_col)
    if target_sheet == "集团":
        return sum_ref_formula(GROUP_COMPONENT_SHEETS, row, target_col)
    return ref_formula(snapshot_sheet_name(month), row, source_col)


def fill_target_month(
    ws_target: openpyxl.worksheet.worksheet.Worksheet,
    source: Dict[str, object],
    month: int,
    target_col: int,
    source_col: int,
    output_evaluator: FormulaEvaluator,
) -> Tuple[int, int, int]:
    copied_cells = 0
    formula_cells = 0
    mismatch_count = 0
    for row in DATA_ROWS:
        if is_formula_cell(ws_target, row, target_col):
            formula_cells += 1
            continue
        source_value = get_source_numeric(source, row, source_col)
        ws_target.cell(row, target_col).value = target_cell_formula(
            month=month,
            target_sheet=ws_target.title,
            row=row,
            target_col=target_col,
            source_col=source_col,
        )
        copied_cells += 1
        written = output_evaluator.get_numeric(ws_target.title, row, target_col)
        if abs(written - source_value) > 0.005:
            mismatch_count += 1
    return copied_cells, formula_cells, mismatch_count


def snapshot_sheet_name(month: int) -> str:
    return f"终快照_{month}月"


def sheet_order(sheet_name: str) -> int:
    return DISPLAY_SHEET_INDEX.get(sheet_name, 999)


def copy_sheet_layout(
    ws_source: openpyxl.worksheet.worksheet.Worksheet,
    ws_target: openpyxl.worksheet.worksheet.Worksheet,
) -> None:
    if ws_source.freeze_panes:
        ws_target.freeze_panes = ws_source.freeze_panes
    ws_target.sheet_view.showGridLines = ws_source.sheet_view.showGridLines
    ws_target.sheet_properties.tabColor = copy(ws_source.sheet_properties.tabColor)
    ws_target.sheet_format.defaultRowHeight = ws_source.sheet_format.defaultRowHeight
    ws_target.sheet_format.defaultColWidth = ws_source.sheet_format.defaultColWidth

    for key, dim in ws_source.column_dimensions.items():
        target_dim = ws_target.column_dimensions[key]
        target_dim.width = dim.width
        target_dim.hidden = dim.hidden
        target_dim.bestFit = dim.bestFit
        target_dim.outlineLevel = dim.outlineLevel
        target_dim.collapsed = dim.collapsed

    for key, dim in ws_source.row_dimensions.items():
        target_dim = ws_target.row_dimensions[key]
        target_dim.height = dim.height
        target_dim.hidden = dim.hidden
        target_dim.outlineLevel = dim.outlineLevel
        target_dim.collapsed = dim.collapsed


def copy_cell_appearance(
    source_cell: openpyxl.cell.cell.Cell,
    target_cell: openpyxl.cell.cell.Cell,
) -> None:
    if source_cell.has_style:
        target_cell.font = copy(source_cell.font)
        target_cell.fill = copy(source_cell.fill)
        target_cell.border = copy(source_cell.border)
        target_cell.alignment = copy(source_cell.alignment)
        target_cell.protection = copy(source_cell.protection)
        target_cell.number_format = source_cell.number_format


def build_final_snapshot_sheet(
    wb_out: openpyxl.Workbook,
    source: Dict[str, object],
    month: int,
) -> str:
    sheet_name = snapshot_sheet_name(month)
    if sheet_name in wb_out.sheetnames:
        wb_out.remove(wb_out[sheet_name])

    ws_source = source["wb_formula"][FINAL_SHEET_NAME]
    ws_snapshot = wb_out.create_sheet(sheet_name)
    copy_sheet_layout(ws_source, ws_snapshot)

    for row in range(1, ws_source.max_row + 1):
        for col in range(1, ws_source.max_column + 1):
            source_cell = ws_source.cell(row, col)
            target_cell = ws_snapshot.cell(row, col)
            target_cell.value = get_source_value(source, FINAL_SHEET_NAME, row, col)
            copy_cell_appearance(source_cell, target_cell)

    for merged_range in ws_source.merged_cells.ranges:
        ws_snapshot.merge_cells(str(merged_range))

    # Freeze the snapshot sheets with row 5 / column A locked, so the split
    # intersection stays between A5 and B6 as expected in Excel.
    ws_snapshot.freeze_panes = "B6"
    apply_zero_dash_formats(ws_snapshot)
    return sheet_name


def set_year_label(wb: openpyxl.Workbook, year: int) -> None:
    for ws in wb.worksheets:
        if ws.title == "分月映射核对":
            continue
        ws["A5"] = f"{year}年"


def build_check_sheet(
    wb: openpyxl.Workbook,
    year: int,
    month_checks: List[Dict[str, object]],
    sheet_checks: List[Dict[str, object]],
    notes: List[str],
) -> None:
    if "分月映射核对" in wb.sheetnames:
        wb.remove(wb["分月映射核对"])
    ws = wb.create_sheet("分月映射核对")

    thin = Side(style="thin", color="D6DCE5")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    title_fill = PatternFill("solid", fgColor="EAF2FB")
    section_fill = PatternFill("solid", fgColor="E8F5EE")
    header_fill = PatternFill("solid", fgColor="1F4E79")
    warn_fill = PatternFill("solid", fgColor="FFF4E5")
    subtotal_fill = PatternFill("solid", fgColor="FFF4DE")
    total_fill = PatternFill("solid", fgColor="E9F4FF")
    status_fill = {
        "pass": PatternFill("solid", fgColor="ECF8F1"),
        "warn": PatternFill("solid", fgColor="FFF1F1"),
        "pending": PatternFill("solid", fgColor="F5F6F8"),
    }
    status_font = {
        "pass": "0A6B43",
        "warn": "A12B2B",
        "pending": "6B7280",
    }

    widths = {
        "A": 10,
        "B": 20,
        "C": 34,
        "D": 28,
        "E": 16,
        "F": 12,
        "G": 12,
        "H": 16,
        "I": 16,
        "J": 16,
        "K": 16,
        "L": 18,
        "M": 14,
    }
    for col, width in widths.items():
        ws.column_dimensions[col].width = width

    ws.merge_cells("A1:M1")
    ws["A1"] = f"{year}年 Q1 分部门分月映射核对"
    ws["A1"].font = Font(name="Microsoft YaHei", bold=True, size=15, color="1F4E79")
    ws["A1"].fill = title_fill
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center")

    ws.merge_cells("A2:M2")
    ws["A2"] = "这张表只记录取数来源与链接关系；金额列直接链接到分月部门页，不承担汇总对账职责；真正的差异核对请看《终快照纵向核对》。"
    ws["A2"].alignment = Alignment(horizontal="left", vertical="center")

    row = 3
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=13)
    ws.cell(row=row, column=1, value="一、输入文件与月份状态")
    ws.cell(row=row, column=1).font = Font(name="Microsoft YaHei", bold=True, color="1F4E79")
    ws.cell(row=row, column=1).fill = section_fill
    row += 1

    headers = ["月份", "映射状态", "来源文件", "备注", "部门页数", "写入单元格", "公式保留格", "差异数"]
    for idx, header in enumerate(headers, start=1):
        cell = ws.cell(row=row, column=idx, value=header)
        cell.font = Font(name="Microsoft YaHei", bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.border = border
        cell.alignment = Alignment(horizontal="center", vertical="center")
    row += 1

    for item in month_checks:
        values = [
            item["month"],
            item["status_label"],
            item["fileName"],
            item["note"],
            item["sheetCount"],
            item["copiedCells"],
            item["formulaCells"],
            item["mismatches"],
        ]
        status = str(item["status"])
        for idx, value in enumerate(values, start=1):
            cell = ws.cell(row=row, column=idx, value=value)
            cell.border = border
            cell.alignment = Alignment(horizontal="center" if idx != 3 and idx != 4 else "left")
            if idx == 2:
                cell.fill = status_fill.get(status, status_fill["pending"])
                cell.font = Font(name="Microsoft YaHei", bold=True, color=status_font.get(status, "6B7280"))
        row += 1

    if notes:
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=13)
        ws.cell(row=row, column=1, value="提示")
        ws.cell(row=row, column=1).font = Font(name="Microsoft YaHei", bold=True, color="9C6500")
        ws.cell(row=row, column=1).fill = warn_fill
        row += 1
        for note in notes:
            ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=13)
            cell = ws.cell(row=row, column=1, value=f"• {note}")
            cell.fill = warn_fill
            cell.border = border
            cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
            row += 1

    row += 1
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=13)
    ws.cell(row=row, column=1, value="二、部门页取数明细（非汇总对账）")
    ws.cell(row=row, column=1).font = Font(name="Microsoft YaHei", bold=True, color="1F4E79")
    ws.cell(row=row, column=1).fill = section_fill
    row += 1

    headers = [
        "月份",
        "部门页",
        "来源终页列",
        "来源列说明",
        "写入列",
        "写入单元格",
        "公式保留格",
        "发布额",
        "毛利",
        "人力成本小计",
        "运营费用合计",
        "利润",
        "取值方式",
    ]
    for idx, header in enumerate(headers, start=1):
        cell = ws.cell(row=row, column=idx, value=header)
        cell.font = Font(name="Microsoft YaHei", bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.border = border
        cell.alignment = Alignment(horizontal="center", vertical="center")
    row += 1

    for item in sheet_checks:
        values = [
            item["month"],
            item["targetSheet"],
            item["sourceCol"],
            item["sourceLabel"],
            item["targetCol"],
            item["copiedCells"],
            item["formulaCells"],
            None,
            None,
            None,
            None,
            None,
            formula_link_mode(str(item["targetSheet"])),
        ]
        for idx, value in enumerate(values, start=1):
            cell = ws.cell(row=row, column=idx, value=value)
            cell.border = border
            cell.alignment = Alignment(horizontal="center" if idx not in (2, 4) else "left")
            if idx in (8, 9, 10, 11, 12):
                metric_row = {8: 6, 9: 21, 10: 35, 11: 56, 12: 63}[idx]
                target_col = MONTH_TO_TARGET_COL[int(item["month"])]
                cell.value = ref_formula(str(item["targetSheet"]), metric_row, target_col)
                cell.number_format = '#,##0.00;[Red](#,##0.00);"-"'
            if str(item["targetSheet"]) == "科技合计":
                cell.fill = subtotal_fill
                cell.font = Font(name="Microsoft YaHei", bold=True, color="7A4B00")
            elif str(item["targetSheet"]) == "集团":
                cell.fill = total_fill
                cell.font = Font(name="Microsoft YaHei", bold=True, color="1F2937")
        row += 1

    ws.freeze_panes = "A5"


def build_snapshot_reconcile_records(
    wb_out: openpyxl.Workbook,
    sources: Dict[int, Dict[str, object]],
    snapshot_sheets: Dict[int, str],
) -> Tuple[List[Dict[str, object]], List[Dict[str, object]]]:
    output_evaluator = FormulaEvaluator(wb_out)
    detail_checks: List[Dict[str, object]] = []
    rollup_checks: List[Dict[str, object]] = []

    for month in sorted(sources.keys()):
        source = sources[month]
        snapshot_name = snapshot_sheets[month]
        target_col = MONTH_TO_TARGET_COL[month]
        sheet_profit_map: Dict[str, float] = {}

        for target_sheet in DISPLAY_SHEET_ORDER:
            source_col = SHEET_TO_SOURCE_COL[target_sheet]
            source_value = get_source_numeric(source, PROFIT_ROW, source_col)
            target_value = output_evaluator.get_numeric(target_sheet, PROFIT_ROW, target_col)
            diff = target_value - source_value
            status = "pass" if abs(diff) < 0.005 else "warn"
            sheet_profit_map[target_sheet] = target_value
            detail_checks.append(
                {
                    "month": month,
                    "targetSheet": target_sheet,
                    "snapshotSheet": snapshot_name,
                    "sourceCell": f"{get_column_letter(source_col)}{PROFIT_ROW}",
                    "targetCell": f"{get_column_letter(target_col)}{PROFIT_ROW}",
                    "sourceValue": source_value,
                    "targetValue": target_value,
                    "difference": diff,
                    "status": status,
                    "statusLabel": "核对一致" if status == "pass" else "核对异常",
                }
            )

        tech_sum = sum(sheet_profit_map[name] for name in TECH_DETAIL_SHEETS)
        tech_total = sheet_profit_map["科技合计"]
        tech_diff = tech_total - tech_sum
        rollup_checks.append(
            {
                "month": month,
                "groupName": "科技板块小计",
                "memberSheets": TECH_DETAIL_SHEETS,
                "sourceText": "泡泡网 + IT168 + 流量事业部 + 平台营销 + MCN业务部",
                "sourceValue": tech_sum,
                "targetText": "科技合计",
                "targetSheet": "科技合计",
                "targetValue": tech_total,
                "difference": tech_diff,
                "status": "pass" if abs(tech_diff) < 0.005 else "warn",
                "statusLabel": "核对一致" if abs(tech_diff) < 0.005 else "核对异常",
            }
        )

        group_sum = sum(sheet_profit_map[name] for name in GROUP_COMPONENT_SHEETS)
        group_total = sheet_profit_map["集团"]
        group_diff = group_total - group_sum
        rollup_checks.append(
            {
                "month": month,
                "groupName": "集团合计",
                "memberSheets": GROUP_COMPONENT_SHEETS,
                "sourceText": "科技合计 + UX + ITPUB + 职能部门 + 公司层面",
                "sourceValue": group_sum,
                "targetText": "集团",
                "targetSheet": "集团",
                "targetValue": group_total,
                "difference": group_diff,
                "status": "pass" if abs(group_diff) < 0.005 else "warn",
                "statusLabel": "核对一致" if abs(group_diff) < 0.005 else "核对异常",
            }
        )

    return detail_checks, rollup_checks


def build_snapshot_reconcile_sheet(
    wb: openpyxl.Workbook,
    year: int,
    detail_checks: List[Dict[str, object]],
    rollup_checks: List[Dict[str, object]],
) -> None:
    if SNAPSHOT_RECON_SHEET_NAME in wb.sheetnames:
        wb.remove(wb[SNAPSHOT_RECON_SHEET_NAME])
    ws = wb.create_sheet(SNAPSHOT_RECON_SHEET_NAME)

    thin = Side(style="thin", color="D6DCE5")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    title_fill = PatternFill("solid", fgColor="F8EFE3")
    section_fill = PatternFill("solid", fgColor="EAF4EF")
    header_fill = PatternFill("solid", fgColor="8C4B15")
    status_fill = {
        "pass": PatternFill("solid", fgColor="ECF8F1"),
        "warn": PatternFill("solid", fgColor="FFF1F1"),
        "pending": PatternFill("solid", fgColor="F5F6F8"),
    }
    subtotal_fill = PatternFill("solid", fgColor="FFF4DE")
    total_fill = PatternFill("solid", fgColor="E9F4FF")
    status_font = {
        "pass": "0A6B43",
        "warn": "A12B2B",
        "pending": "6B7280",
    }

    widths = {
        "A": 8,
        "B": 16,
        "C": 14,
        "D": 14,
        "E": 16,
        "F": 16,
        "G": 16,
        "H": 16,
        "I": 14,
    }
    for col, width in widths.items():
        ws.column_dimensions[col].width = width

    def paint_header(row: int, headers: List[str]) -> int:
        for idx, header in enumerate(headers, start=1):
            cell = ws.cell(row=row, column=idx, value=header)
            cell.font = Font(name="Microsoft YaHei", bold=True, color="FFFFFF")
            cell.fill = header_fill
            cell.border = border
            cell.alignment = Alignment(horizontal="center", vertical="center")
        return row + 1

    def paint_detail_records(row: int, records: List[Dict[str, object]]) -> int:
        for item in records:
            values = [
                item["month"],
                item["targetSheet"],
                item["snapshotSheet"],
                item["sourceCell"],
                item["targetCell"],
                None,
                None,
                None,
                None,
            ]
            for idx, value in enumerate(values, start=1):
                cell = ws.cell(row=row, column=idx, value=value)
                cell.border = border
                cell.alignment = Alignment(horizontal="center" if idx not in (2, 3) else "left")
                if idx in (6, 7, 8):
                    cell.number_format = '#,##0.00;[Red](#,##0.00);"-"'
                if idx == 6:
                    cell.value = f"={quote_sheet_name(str(item['snapshotSheet']))}!{item['sourceCell']}"
                elif idx == 7:
                    month_target_col = MONTH_TO_TARGET_COL[int(item["month"])]
                    cell.value = ref_formula(str(item["targetSheet"]), PROFIT_ROW, month_target_col)
                elif idx == 8:
                    cell.value = f"=G{row}-F{row}"
                elif idx == 9:
                    cell.value = f'=IF(ABS(H{row})<0.005,"核对一致","核对异常")'
                if str(item["targetSheet"]) == "科技合计":
                    cell.fill = subtotal_fill
                    cell.font = Font(name="Microsoft YaHei", bold=True, color="7A4B00")
                elif str(item["targetSheet"]) == "集团":
                    cell.fill = total_fill
                    cell.font = Font(name="Microsoft YaHei", bold=True, color="1F2937")
            row += 1
        return row

    def paint_rollup_records(row: int, records: List[Dict[str, object]]) -> int:
        for item in records:
            values = [
                item["month"],
                item["groupName"],
                item["sourceText"],
                None,
                item["targetText"],
                None,
                None,
                None,
            ]
            for idx, value in enumerate(values, start=1):
                cell = ws.cell(row=row, column=idx, value=value)
                cell.border = border
                cell.alignment = Alignment(horizontal="center" if idx not in (3, 5) else "left")
                if idx in (4, 6, 7):
                    cell.number_format = '#,##0.00;[Red](#,##0.00);"-"'
                if idx == 4:
                    month_target_col = MONTH_TO_TARGET_COL[int(item["month"])]
                    cell.value = sum_ref_formula(list(item["memberSheets"]), PROFIT_ROW, month_target_col)
                elif idx == 6:
                    month_target_col = MONTH_TO_TARGET_COL[int(item["month"])]
                    cell.value = ref_formula(str(item["targetSheet"]), PROFIT_ROW, month_target_col)
                elif idx == 7:
                    cell.value = f"=F{row}-D{row}"
                elif idx == 8:
                    cell.value = f'=IF(ABS(G{row})<0.005,"核对一致","核对异常")'
                if str(item["groupName"]) == "科技板块小计":
                    cell.fill = subtotal_fill
                    cell.font = Font(name="Microsoft YaHei", bold=True, color="7A4B00")
                elif str(item["groupName"]) == "集团合计":
                    cell.fill = total_fill
                    cell.font = Font(name="Microsoft YaHei", bold=True, color="1F2937")
            row += 1
        return row

    ws.merge_cells("A1:I1")
    ws["A1"] = f"{year}年 Q1 净利润纵向核对"
    ws["A1"].font = Font(name="Microsoft YaHei", bold=True, size=15, color="8C4B15")
    ws["A1"].fill = title_fill
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center")

    ws.merge_cells("A2:I2")
    ws["A2"] = "这里只核对净利润。金额列均为公式链接：先核对每个部门页利润是否与终快照一致，再核对科技板块与集团的汇总链。"
    ws["A2"].alignment = Alignment(horizontal="left", vertical="center")
    ws.merge_cells("A3:I3")
    ws["A3"] = GROUP_ROLLUP_NOTE
    ws["A3"].alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

    row = 5
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=9)
    ws.cell(row=row, column=1, value="一、逐页净利润映射核对")
    ws.cell(row=row, column=1).font = Font(name="Microsoft YaHei", bold=True, color="1F4E79")
    ws.cell(row=row, column=1).fill = section_fill
    row += 1
    row = paint_header(row, ["月份", "部门页", "终快照页", "快照单元格", "分月单元格", "快照利润", "分月利润", "差异", "状态"])
    row = paint_detail_records(row, detail_checks)

    row += 1
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=9)
    ws.cell(row=row, column=1, value="二、净利润汇总链核对")
    ws.cell(row=row, column=1).font = Font(name="Microsoft YaHei", bold=True, color="1F4E79")
    ws.cell(row=row, column=1).fill = section_fill
    row += 1
    row = paint_header(row, ["月份", "汇总项", "组成来源", "来源合计", "对照项", "对照值", "差异", "状态"])
    paint_rollup_records(row, rollup_checks)

    ws.freeze_panes = "A7"


def build_summary(
    output_path: Path,
    month_checks: List[Dict[str, object]],
    sheet_checks: List[Dict[str, object]],
    notes: List[str],
) -> Dict[str, object]:
    return {
        "generatedFile": output_path.name,
        "generatedAt": "",
        "notes": notes,
        "monthChecks": month_checks,
        "sheetChecks": sheet_checks,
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
    if not any(provided_files.values()):
        raise RuntimeError("请至少上传 1 个月度决算文件。")

    sources: Dict[int, Dict[str, object]] = {}
    snapshot_sheets: Dict[int, str] = {}
    month_checks: List[Dict[str, object]] = []
    sheet_checks: List[Dict[str, object]] = []
    notes: List[str] = []
    notes.append("《分月映射核对》只负责记录来源列与写入状态；真正按数值比差异，请看《终快照纵向核对》。")
    notes.append(GROUP_ROLLUP_NOTE)

    for month, file_path in provided_files.items():
        if not file_path:
            month_checks.append(
                {
                    "month": month,
                    "status": "pending",
                    "status_label": "待补",
                    "fileName": "未上传",
                    "note": "该月份保留模板空白，可后续补传。",
                    "sheetCount": 0,
                    "copiedCells": 0,
                    "formulaCells": 0,
                    "mismatches": 0,
                }
            )
            notes.append(f"{month}月文件未上传，输出结果仅保留该月模板空白。")
            continue
        sources[month] = load_source(file_path, month)

    wb_out = openpyxl.load_workbook(template_path)
    set_year_label(wb_out, args.year)
    wb_out.calculation.calcMode = "auto"
    wb_out.calculation.fullCalcOnLoad = True
    wb_out.calculation.forceFullCalc = True

    for month in sorted(sources.keys()):
        source = sources[month]
        ws_formula = source["ws_formula"]
        target_col = MONTH_TO_TARGET_COL[month]
        month_copied = 0
        month_formula = 0
        month_mismatches = 0
        cache_status = source["cache_status"]

        snapshot_sheets[month] = build_final_snapshot_sheet(wb_out, source, month)
        output_evaluator = FormulaEvaluator(wb_out)

        for target_sheet in DISPLAY_SHEET_ORDER:
            source_col = SHEET_TO_SOURCE_COL[target_sheet]
            if target_sheet not in wb_out.sheetnames:
                raise RuntimeError(f"模板中缺少部门页：{target_sheet}")
            ws_target = wb_out[target_sheet]
            copied_cells, formula_cells, mismatch_count = fill_target_month(
                ws_target=ws_target,
                source=source,
                month=month,
                target_col=target_col,
                source_col=source_col,
                output_evaluator=output_evaluator,
            )
            month_copied += copied_cells
            month_formula += formula_cells
            month_mismatches += mismatch_count
            sheet_checks.append(
                {
                    "month": month,
                    "targetSheet": target_sheet,
                    "sourceCol": get_column_letter(source_col),
                    "sourceLabel": find_source_label(ws_formula, source_col),
                    "targetCol": get_column_letter(target_col),
                    "copiedCells": copied_cells,
                    "formulaCells": formula_cells,
                    "publishAmount": get_source_numeric(source, 6, source_col),
                    "grossProfit": get_source_numeric(source, 21, source_col),
                    "laborCostSubtotal": get_source_numeric(source, 35, source_col),
                    "operatingExpenseTotal": get_source_numeric(source, 56, source_col),
                    "profit": get_source_numeric(source, 63, source_col),
                    "status": status_from_counts(mismatch_count, copied_cells, formula_cells),
                    "status_label": "写入一致" if mismatch_count == 0 else "写入异常",
                }
            )

        note = f"严格读取“{FINAL_SHEET_NAME}”工作表并写入 {get_column_letter(target_col)} 列。"
        formula_cells = int(cache_status["formulaCells"])
        missing_cache = int(cache_status["missingCache"])
        if formula_cells and missing_cache:
            note += f" 该文件公式缓存缺失 {missing_cache}/{formula_cells}，已改用工作簿公式本地补算。"

        month_checks.append(
            {
                "month": month,
                "status": status_from_counts(month_mismatches, month_copied, month_formula),
                "status_label": "映射完成" if month_mismatches == 0 else "映射异常",
                "fileName": Path(str(source["path"])).name,
                "note": note,
                "sheetCount": len(SHEET_TO_SOURCE_COL),
                "copiedCells": month_copied,
                "formulaCells": month_formula,
                "mismatches": month_mismatches,
            }
        )

        if formula_cells and missing_cache:
            notes.append(
                f"{month}月文件检测到公式缓存缺失 {missing_cache}/{formula_cells}，本次已按工作簿公式做本地补算。"
            )

    month_checks.sort(key=lambda item: int(item["month"]))
    sheet_checks.sort(key=lambda item: (int(item["month"]), sheet_order(str(item["targetSheet"]))))
    vertical_detail_checks, rollup_checks = build_snapshot_reconcile_records(wb_out, sources, snapshot_sheets)
    build_check_sheet(wb_out, args.year, month_checks, sheet_checks, notes)
    build_snapshot_reconcile_sheet(wb_out, args.year, vertical_detail_checks, rollup_checks)

    for ws in wb_out.worksheets:
        apply_zero_dash_formats(ws)
    wb_out.save(output_path)
    wb_out.close()

    for source in sources.values():
        source["wb_data"].close()
        source["wb_formula"].close()

    print(f"[OK] generated: {output_path}")
    if args.summary_json:
        summary = build_summary(output_path, month_checks, sheet_checks, notes)
        print("SUMMARY_JSON:" + json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()
