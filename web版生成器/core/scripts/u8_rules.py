# -*- coding: utf-8 -*-
"""
Shared U8 helper rules.

These helpers centralize low-to-medium risk U8 parsing rules without
changing the surrounding processing flow.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Dict

import yaml


def parse_u8_dept_code(value: object) -> str:
    """
    Extract the numeric department code from a U8 department header.
    """
    text = str(value or "").strip()
    if not text or text.lower() == "nan":
        return ""

    token = text.split(" ", 1)[0].strip()
    if token.isdigit():
        return token

    matched = re.match(r"^(\d{2,4})(?:\D.*)?$", text)
    return matched.group(1) if matched else ""


def dedupe_parent_child_dept_columns(dept_columns: Dict[int, str]) -> Dict[int, str]:
    """
    If a 2-digit parent department code and its 4-digit child codes both
    appear in the same sheet, keep only the 2-digit parent column.
    """
    parent_codes = set()
    code_by_col = {}

    for col_idx, dept_name in dept_columns.items():
        code = parse_u8_dept_code(dept_name)
        code_by_col[col_idx] = code
        if len(code) == 2:
            parent_codes.add(code)

    result = {}
    for col_idx, dept_name in dept_columns.items():
        code = code_by_col.get(col_idx, "")
        if len(code) == 4 and code[:2] in parent_codes:
            continue
        result[col_idx] = dept_name
    return result


def load_entity_mapping_config(entity_mapping_file: str | Path) -> Dict[str, Any]:
    """
    Load the U8 department-to-settlement-column config through the project's
    shared YAML fallback, so API wrappers and loaders use the same behavior.
    """
    path = Path(entity_mapping_file)
    with open(path, "r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}
