# -*- coding: utf-8 -*-
"""
Lightweight fallback-compatible yaml module for this project.
Provides a minimal `safe_load` used by project configs when PyYAML is absent.
Supported subset:
  - top-level mappings
  - one-level nested mappings
  - one-level lists
  - [] empty list literal
  - plain scalar strings / integers / floats / booleans / null
"""

from __future__ import annotations

from typing import Any, Dict, List


def _strip_inline_comment(line: str) -> str:
    in_single = False
    in_double = False
    out: List[str] = []
    for ch in line:
        if ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double
        if ch == "#" and not in_single and not in_double:
            break
        out.append(ch)
    return "".join(out).rstrip()


def _parse_scalar(value: str) -> Any:
    v = value.strip()
    if not v:
        return ""
    if v in ("[]", "[ ]"):
        return []
    if (v.startswith('"') and v.endswith('"')) or (v.startswith("'") and v.endswith("'")):
        return v[1:-1]
    low = v.lower()
    if low in ("null", "none", "~"):
        return None
    if low == "true":
        return True
    if low == "false":
        return False
    try:
        if "." in v:
            return float(v)
        return int(v)
    except Exception:
        return v


def safe_load(stream: Any) -> Dict[str, Any]:
    if stream is None:
        return {}
    if hasattr(stream, "read"):
        text = stream.read()
    else:
        text = str(stream)

    root: Dict[str, Any] = {}
    current_section: str | None = None

    for raw in text.splitlines():
        line = _strip_inline_comment(raw)
        if not line.strip():
            continue

        indent = len(line) - len(line.lstrip(" "))
        stripped = line.strip()

        if indent == 0:
            if ":" not in stripped:
                continue
            key, rest = stripped.split(":", 1)
            key = key.strip()
            rest = rest.strip()
            if rest == "":
                root[key] = {}
                current_section = key
            else:
                root[key] = _parse_scalar(rest)
                current_section = None
            continue

        # nested level (project files are one-level)
        if current_section is None:
            continue
        container = root.get(current_section)
        if stripped.startswith("- "):
            if not isinstance(container, list):
                container = [] if container in ({}, None, "") else list(container) if isinstance(container, list) else []
                root[current_section] = container
            container.append(_parse_scalar(stripped[2:].strip()))
        else:
            if ":" not in stripped:
                continue
            if not isinstance(container, dict):
                container = {}
                root[current_section] = container
            k, v = stripped.split(":", 1)
            container[k.strip()] = _parse_scalar(v.strip())

    return root
