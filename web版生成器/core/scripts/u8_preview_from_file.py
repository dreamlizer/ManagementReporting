# -*- coding: utf-8 -*-
from __future__ import annotations

import argparse
import json

from build_dept_monthly_from_files import u8_control_vs_mapped_totals


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="U8-only preview summary from uploaded U8 workbook.")
    parser.add_argument("--u8", required=True)
    parser.add_argument("--account-mapping", required=True)
    parser.add_argument("--entity-mapping", required=True)
    parser.add_argument("--summary-json", action="store_true")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    check = u8_control_vs_mapped_totals(
        u8_file=args.u8,
        account_mapping_file=args.account_mapping,
        entity_mapping_file=args.entity_mapping,
        target_u8_total=0.0,
    )

    # U8-only preview has no generated workbook target yet.
    check["targetWrittenTotal"] = None
    check["diffMappedVsTarget"] = None
    check["diffControlVsTarget"] = None
    check["status"] = "pass" if abs(float(check.get("diffControlVsMapped", 0.0))) <= 0.01 else "warn"

    summary = {
        "generatedFile": "",
        "generatedAt": "",
        "rows": [],
        "notes": [],
        "revenuePanels": [],
        "u8ControlCheck": check,
    }
    if args.summary_json:
        print("SUMMARY_JSON:" + json.dumps(summary, ensure_ascii=True, allow_nan=False))
    else:
        print(json.dumps(summary, ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
