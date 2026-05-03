# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List

import openpyxl


def u(value: str) -> str:
    return value.encode("ascii").decode("unicode_escape")


SHEET_FINAL = u(r"\u7ec8")
SHEET_DETAIL = u(r"\u90e8\u95e8\u660e\u7ec6")
SHEET_ADJUST = u(r"\u8c03\u6574")
TEMPLATE_CANDIDATES = [
    u(r"\u51b3\u7b97\u6a21\u677f-\u90e8\u95e8\u660e\u7ec6.xlsx"),
    u(r"\u51b3\u7b97\u6a21\u7248-\u90e8\u95e8\u660e\u7ec6.xlsx"),
]
HEADCOUNT_ROWS = [65, 66, 67]
HEADCOUNT_LINK_COLS = [
    "E",
    "I",
    "J",
    "M",
    "N",
    "R",
    "V",
    "Z",
    "AA",
    "AB",
    "AC",
    "AD",
    "AE",
    "AF",
    "AH",
]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Check key formulas in the monthly department detail template.")
    parser.add_argument("--template", help="Template workbook path. Defaults to templates/department-detail workbook.")
    parser.add_argument("--json", action="store_true", help="Print machine-readable JSON.")
    return parser.parse_args()


def default_template_path() -> Path:
    project_root = Path(__file__).resolve().parents[2]
    template_dir = project_root / "templates"
    for name in TEMPLATE_CANDIDATES:
        candidate = template_dir / name
        if candidate.exists():
            return candidate
    return template_dir / TEMPLATE_CANDIDATES[0]


def expected_formulas() -> Dict[str, str]:
    expected: Dict[str, str] = {}
    for row in HEADCOUNT_ROWS:
        for col in HEADCOUNT_LINK_COLS:
            expected[f"{col}{row}"] = f"={SHEET_DETAIL}!{col}{row}+{SHEET_ADJUST}!{col}{row}"
        expected[f"S{row}"] = f"=SUM(E{row},I{row},J{row},M{row},N{row},R{row})"
        expected[f"AG{row}"] = f"=SUM(AA{row}:AF{row})"
        expected[f"AI{row}"] = f"=SUM(S{row},V{row},Z{row},AG{row},AH{row})"
    return expected


def check_template(template_path: Path) -> Dict[str, object]:
    failures: List[Dict[str, str]] = []
    if not template_path.exists():
        return {
            "status": "fail",
            "template": str(template_path),
            "checks": 0,
            "failures": [{"cell": "", "expected": "existing template workbook", "actual": "missing file"}],
        }

    wb = openpyxl.load_workbook(template_path, data_only=False)
    try:
        if SHEET_FINAL not in wb.sheetnames:
            return {
                "status": "fail",
                "template": str(template_path),
                "checks": 0,
                "failures": [{"cell": SHEET_FINAL, "expected": "worksheet exists", "actual": "missing worksheet"}],
            }
        ws = wb[SHEET_FINAL]
        expected = expected_formulas()
        for cell, formula in expected.items():
            actual = ws[cell].value
            if actual != formula:
                failures.append(
                    {
                        "cell": f"{SHEET_FINAL}!{cell}",
                        "expected": formula,
                        "actual": "" if actual is None else str(actual),
                    }
                )
        return {
            "status": "pass" if not failures else "fail",
            "template": str(template_path),
            "checks": len(expected),
            "failures": failures,
        }
    finally:
        wb.close()


def main() -> int:
    args = parse_args()
    template_path = Path(args.template).resolve() if args.template else default_template_path()
    result = check_template(template_path)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, allow_nan=False))
    elif result["status"] == "pass":
        print(f"Template formula checks passed: {result['checks']} cells")
    else:
        print(f"Template formula checks failed: {template_path}", file=sys.stderr)
        for failure in result["failures"]:
            print(
                f"- {failure['cell']}: expected {failure['expected']!r}, got {failure['actual']!r}",
                file=sys.stderr,
            )
    return 0 if result["status"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
