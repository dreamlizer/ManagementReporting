# -*- coding: utf-8 -*-
"""
数据处理器：把原始财务数据映射、汇总、分摊到决算模板的各行列
"""
import pandas as pd
import openpyxl
from pathlib import Path
from openpyxl.utils import column_index_from_string
from openpyxl.styles import Font

BASE_DIR   = Path(r"W:/盛拓工作/财务数据自动化")
TEMPLATE   = BASE_DIR / "模版文件" / "决算模版-部门明细.xlsx"
OUTPUT_DIR = BASE_DIR / "决算报表" / "2026年"
NON_OPERATING_SETTLEMENT_COLS = {"AA", "AC", "AF", "AH"}
# U8写入口径：Workbuddy筛选后的“运营体+取数科目”需要落到这些模板行。
U8_WRITE_ROWS = list(range(15, 19)) + [33] + list(range(36, 55)) + [58, 59]
REPORT_FONT_NAME = "Microsoft YaHei"
REPORT_NUM_FONT_NAME = "Times New Roman"
REPORT_NUM_FMT = '#,##0.00;[Red](#,##0.00);"-"'
PAYROLL_WRITE_ROWS = [26, 27, 28, 29, 31]
PAYROLL_ROW_LABELS = {
    26: "提成",
    27: "工资",
    28: "裁撤成本",
    29: "社保",
    31: "奖惩基金",
}
PAYROLL_BIZ_DEPT_MAPPING = {
    "E": ("泡泡网", ["泡泡网-编辑部", "泡泡网-销售部"]),
    "I": ("IT168", ["IT168网站-编辑部", "IT168网站-销售部", "爱极客事业部"]),
    "J": ("流量事业部", ["流量事业部"]),
    "R": ("MCN业务部", ["MCN业务部"]),
    "V": ("UX", ["新媒体营销部-编辑运营部", "新媒体营销部-销售部"]),
    "Z": ("ITPUB", ["IT企业事业部-编辑运营部", "IT企业事业部-管理部", "IT企业事业部-销售部", "IT企业事业部-技术部"]),
}
PAYROLL_FUNC_DEPT_MAPPING = {
    "AA": ("人力行政部", "人力行政部"),
    "AC": ("财法部", "财法部"),
    "AF": ("总裁室", "总裁室"),
    "AH": ("技术部", "技术部"),
}
PAYROLL_KEY_BASE = "求和项:当月基本工资汇总"
PAYROLL_KEY_SERVICE_PAY = "求和项:服务费（发薪）"
PAYROLL_KEY_SERVICE_PAY_ALT = "求和项:服务费(发薪）"
PAYROLL_KEY_TAX_OTHER = "求和项:税前其他"
PAYROLL_KEY_REWARD = "求和项:绩效奖金"
PAYROLL_KEY_PROJECT = "求和项:项目奖金"
PAYROLL_KEY_COMMISSION = "求和项:提成"
PAYROLL_KEY_LAYOFF = "求和项:离职补偿（不扣税）"
PAYROLL_KEY_SERVICE_SB = "求和项:服务费（社保）"
PAYROLL_KEY_SERVICE_SB_ALT = "求和项:服务费(社保）"
PAYROLL_SB_KEYS = [
    "求和项:养老企业",
    "求和项:失业企业",
    "求和项:工伤企业",
    "求和项:医疗企业",
    "求和项:住房公积金企业",
    "求和项:管理服务费",
]


def unique_path(path):
    """文件存在则自动加 _v2/_v3...，绝不覆盖旧文件"""
    if not path.exists():
        return path
    stem, suffix = path.stem, path.suffix
    n = 2
    while True:
        candidate = path.parent / f"{stem}_v{n}{suffix}"
        if not candidate.exists():
            return candidate
        n += 1


def safe_num(value):
    return float(value) if isinstance(value, (int, float)) else 0.0


def first_key_num(data, keys):
    for key in keys:
        if key in data:
            return safe_num(data.get(key, 0))
    return 0.0


def apply_sheet_font(ws):
    for row in ws.iter_rows():
        for cell in row:
            if cell.value is not None:
                target_font = REPORT_NUM_FONT_NAME if cell.number_format == REPORT_NUM_FMT else REPORT_FONT_NAME
                cell.font = clone_font(cell.font, name=target_font, scheme=None)


def clone_font(font, **overrides):
    color_value = None
    if font.color is not None:
        color_type = getattr(font.color, "type", None)
        if color_type == "rgb":
            color_value = font.color.rgb
        elif color_type == "theme":
            color_value = None
        else:
            color_value = getattr(font.color, "index", None)

    params = {
        "name": font.name,
        "size": font.sz,
        "bold": font.bold,
        "italic": font.italic,
        "vertAlign": font.vertAlign,
        "underline": font.underline,
        "strike": font.strike,
        "color": color_value,
        "charset": font.charset,
        "outline": font.outline,
        "shadow": font.shadow,
        "condense": font.condense,
        "extend": font.extend,
        "family": font.family,
        "scheme": None,
    }
    params.update(overrides)
    return Font(**params)


def set_numeric_font(cell, *, bold=None, color=None, underline=None):
    inherited_color = None
    if color is None and getattr(cell.font.color, "type", None) == "rgb":
        inherited_color = cell.font.color.rgb
    cell.font = clone_font(
        cell.font,
        name=REPORT_NUM_FONT_NAME,
        bold=cell.font.bold if bold is None else bold,
        color=inherited_color if color is None else color,
        underline=cell.font.underline if underline is None else underline,
        scheme=None,
    )


def apply_numeric_font_range(ws, columns, start_row, end_row, *, bold=None, color=None, underline=None):
    for row in range(start_row, end_row + 1):
        for col_idx in columns:
            set_numeric_font(ws.cell(row=row, column=col_idx), bold=bold, color=color, underline=underline)


def apply_dark_row_style(ws, row, start_col, end_col, *, border, fill, text_cols=(), numeric_cols=(), underline=None):
    for col_idx in range(start_col, end_col + 1):
        cell = ws.cell(row=row, column=col_idx)
        cell.fill = fill
        cell.border = border
        if cell.value is None:
            continue
        if col_idx in numeric_cols:
            set_numeric_font(cell, bold=True, color="FFFFFF", underline=underline)
        else:
            cell.font = cell.font.copy(name=REPORT_FONT_NAME, bold=True, color="FFFFFF", underline=underline)


def get_revenue_metric_map(month):
    if month <= 2:
        publish_metric = f"发布额{month}月"
    elif month == 3:
        publish_metric = "发布额3月"
    else:
        publish_metric = "发布额合计"
    return {
        6: publish_metric,
        9: "返点",
        10: "成本1",
        11: "成本2",
        12: "成本3",
    }


def aggregate_payroll_by_target(payroll_raw):
    """
    按 Workbody 当前落表规则，把法人表数据精确汇总到部门明细目标列。
    返回:
      target_data: {目标列: {指标名: 金额}}
      used_depts: 实际参与汇总的法人表部门集合
    """
    target_data = {
        col: {label: 0.0 for label in PAYROLL_ROW_LABELS.values()}
        for col in list(PAYROLL_BIZ_DEPT_MAPPING.keys()) + list(PAYROLL_FUNC_DEPT_MAPPING.keys())
    }
    used_depts = set()

    def collect_metrics(dept_names):
        metrics = {label: 0.0 for label in PAYROLL_ROW_LABELS.values()}
        for dept_name in dept_names:
            data = payroll_raw.get(dept_name)
            if not data:
                continue
            used_depts.add(dept_name)
            metrics["提成"] += safe_num(data.get(PAYROLL_KEY_COMMISSION, 0))
            metrics["工资"] += safe_num(data.get(PAYROLL_KEY_BASE, 0))
            metrics["工资"] += first_key_num(data, [PAYROLL_KEY_SERVICE_PAY, PAYROLL_KEY_SERVICE_PAY_ALT])
            metrics["工资"] += safe_num(data.get(PAYROLL_KEY_TAX_OTHER, 0))
            metrics["裁撤成本"] += safe_num(data.get(PAYROLL_KEY_LAYOFF, 0))
            metrics["社保"] += sum(safe_num(data.get(key, 0)) for key in PAYROLL_SB_KEYS)
            metrics["社保"] += first_key_num(data, [PAYROLL_KEY_SERVICE_SB, PAYROLL_KEY_SERVICE_SB_ALT])
            metrics["奖惩基金"] += safe_num(data.get(PAYROLL_KEY_REWARD, 0))
            metrics["奖惩基金"] += safe_num(data.get(PAYROLL_KEY_PROJECT, 0))
        return metrics

    for target_col, (_, dept_list) in PAYROLL_BIZ_DEPT_MAPPING.items():
        target_data[target_col] = collect_metrics(dept_list)
    for target_col, (_, dept_name) in PAYROLL_FUNC_DEPT_MAPPING.items():
        target_data[target_col] = collect_metrics([dept_name])

    return target_data, used_depts


def build_revenue_intermediate_sheet(
    wb,
    ws_detail,
    year,
    month,
    monthly_revenue,
):
    """
    生成发布额中间表：
      - 行：发布额/返点/成本1/成本2/成本3
      - 列：模板目标列，对应原始发布额来源结构
      - 供人工按业务类型横向核对
      - 供部门明细按目标单元格逐格引用
    """
    from openpyxl.styles import Alignment, Font, PatternFill, Border, Side

    sheet_name = "发布额中间表"
    if sheet_name in wb.sheetnames:
        wb.remove(wb[sheet_name])
    ws = wb.create_sheet(sheet_name)

    thin = Side(style="thin", color="D7E3F0")
    double_side = Side(style="double", color="7A8AA0")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    total_border = Border(left=thin, right=thin, top=thin, bottom=double_side)
    title_fill = PatternFill("solid", fgColor="EAF2FB")
    header_fill = PatternFill("solid", fgColor="1F4E79")
    stripe_fill = PatternFill("solid", fgColor="FAFCFE")
    section_fill = PatternFill("solid", fgColor="E8F5EE")

    metric_map = get_revenue_metric_map(month)
    publish_row_num = 6
    rebate_row_num = 9
    cost_row_nums = [10, 11, 12]
    target_cols = sorted(
        {col for mapping in REVENUE_ROW_MAPPING.values() for col in mapping.keys()},
        key=openpyxl.utils.column_index_from_string,
    )

    source_headers = {}
    for row_mapping in REVENUE_ROW_MAPPING.values():
        for col_letter, source in row_mapping.items():
            source_headers.setdefault(col_letter, source)

    end_col = openpyxl.utils.get_column_letter(len(target_cols) + 5)
    ws.merge_cells(f"A1:{end_col}1")
    ws["A1"] = f"发布额中间表（{year}年{month:02d}月）"
    ws["A1"].font = Font(name=REPORT_FONT_NAME, bold=True, size=14, color="1F4E79")
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center")
    ws["A1"].fill = title_fill

    ws.column_dimensions["A"].width = 18
    ws.column_dimensions["B"].width = 10
    start_col = 3
    for offset, col_letter in enumerate(target_cols):
        sheet_name_src, biz_type = source_headers[col_letter]
        col_idx = start_col + offset
        excel_col = openpyxl.utils.get_column_letter(col_idx)
        label = f"{sheet_name_src}-{biz_type}"
        ws.column_dimensions[excel_col].width = max(14, min(20, len(label) + 2))
    total_col = start_col + len(target_cols)
    detail_col = total_col + 1
    diff_col = detail_col + 1
    for col_idx in (total_col, detail_col, diff_col):
        ws.column_dimensions[openpyxl.utils.get_column_letter(col_idx)].width = 14

    summary_labels = ["来源发布额", "来源返点", "来源合同成本"]
    for idx, label in enumerate(summary_labels, start=total_col - 2):
        cell = ws.cell(row=2, column=idx, value=label)
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
        cell.alignment = Alignment(horizontal="center")

    headers = ["指标名称", "模板行"] + [f"{source_headers[col][0]}-{source_headers[col][1]}" for col in target_cols] + ["来源合计", "部门明细", "差额"]
    for idx, title in enumerate(headers, start=1):
        cell = ws.cell(row=4, column=idx, value=title)
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border

    ws.cell(row=5, column=1, value="来源结构").font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
    ws.cell(row=5, column=2, value="模板行").font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
    for offset, target_col in enumerate(target_cols):
        col_idx = start_col + offset
        cell = ws.cell(row=5, column=col_idx, value=target_col)
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
        cell.fill = title_fill
        cell.border = border
        cell.alignment = Alignment(horizontal="center", vertical="center")
    for col_idx in (1, 2, total_col, detail_col, diff_col):
        ws.cell(row=5, column=col_idx).fill = title_fill
        ws.cell(row=5, column=col_idx).border = border

    row_index_by_num = {}
    target_col_to_mid_col = {}
    for offset, target_col in enumerate(target_cols):
        target_col_to_mid_col[target_col] = openpyxl.utils.get_column_letter(start_col + offset)

    data_start_row = 6
    ws.row_dimensions[4].height = 34
    ws.row_dimensions[5].height = 22
    layout_rows = [
        ("section", "一、发布额"),
        ("data", publish_row_num),
        ("section", "二、返点"),
        ("data", rebate_row_num),
        ("section", "三、合同成本"),
        ("data", 10),
        ("data", 11),
        ("data", 12),
        ("total", "合同成本合计"),
    ]

    current_row = data_start_row
    for block_type, payload in layout_rows:
        if block_type == "section":
            ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=diff_col)
            cell = ws.cell(row=current_row, column=1, value=payload)
            cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="1F4E79")
            cell.fill = section_fill
            cell.alignment = Alignment(horizontal="left", vertical="center")
            for col in range(1, diff_col + 1):
                ws.cell(row=current_row, column=col).border = border
                ws.cell(row=current_row, column=col).fill = section_fill
            current_row += 1
            continue

        if block_type == "data":
            row_num = payload
            label = str(ws_detail.cell(row=row_num, column=1).value or f"Row{row_num}")
            excel_row = current_row
            row_index_by_num[row_num] = excel_row
            ws.cell(row=excel_row, column=1, value=label)
            ws.cell(row=excel_row, column=2, value=row_num)

            total_refs = []
            detail_refs = []
            for col_offset, target_col in enumerate(target_cols):
                col_idx = start_col + col_offset
                source_sheet, biz_type = REVENUE_ROW_MAPPING[row_num][target_col]
                metric = metric_map[row_num]
                value = safe_num(monthly_revenue.get((source_sheet, biz_type, metric), 0))
                ws.cell(row=excel_row, column=col_idx, value=value if abs(value) > 0 else None)
                ws.cell(row=excel_row, column=col_idx).number_format = REPORT_NUM_FMT
                if abs(value) > 0:
                    set_numeric_font(ws.cell(row=excel_row, column=col_idx))
                total_refs.append(f"{openpyxl.utils.get_column_letter(col_idx)}{excel_row}")
                detail_refs.append(f"'部门明细'!{target_col}{row_num}")

            ws.cell(row=excel_row, column=total_col, value=f"=SUM({','.join(total_refs)})")
            ws.cell(row=excel_row, column=detail_col, value=f"=SUM({','.join(detail_refs)})")
            ws.cell(row=excel_row, column=diff_col, value=f"={openpyxl.utils.get_column_letter(detail_col)}{excel_row}-{openpyxl.utils.get_column_letter(total_col)}{excel_row}")
            for col_idx in (total_col, detail_col, diff_col):
                ws.cell(row=excel_row, column=col_idx).number_format = REPORT_NUM_FMT
                set_numeric_font(ws.cell(row=excel_row, column=col_idx))

            for col in range(1, diff_col + 1):
                ws.cell(row=excel_row, column=col).border = border
                if col in (1, 2):
                    ws.cell(row=excel_row, column=col).fill = title_fill
                elif excel_row % 2 == 1:
                    ws.cell(row=excel_row, column=col).fill = stripe_fill
                ws.cell(row=excel_row, column=col).alignment = Alignment(horizontal="right" if col >= start_col else "left")
            current_row += 1
            continue

        contract_cost_row = current_row
        ws.cell(row=contract_cost_row, column=1, value="合同成本合计").font = Font(name=REPORT_FONT_NAME, bold=True)
        ws.cell(row=contract_cost_row, column=2, value="10-12").font = Font(name=REPORT_FONT_NAME, bold=True)
        for col_idx in range(start_col, diff_col + 1):
            col_letter = openpyxl.utils.get_column_letter(col_idx)
            formula_parts = [f"{col_letter}{row_index_by_num[row_num]}" for row_num in cost_row_nums]
            ws.cell(row=contract_cost_row, column=col_idx, value=f"=SUM({','.join(formula_parts)})")
            ws.cell(row=contract_cost_row, column=col_idx).number_format = REPORT_NUM_FMT
            set_numeric_font(ws.cell(row=contract_cost_row, column=col_idx), bold=True)
        for col_idx in range(1, diff_col + 1):
            ws.cell(row=contract_cost_row, column=col_idx).border = total_border
            ws.cell(row=contract_cost_row, column=col_idx).fill = title_fill
        current_row += 1

    publish_row = row_index_by_num[publish_row_num]
    rebate_row = row_index_by_num[rebate_row_num]

    summary_values = {
        total_col - 2: f"={openpyxl.utils.get_column_letter(total_col)}{publish_row}",
        total_col - 1: f"={openpyxl.utils.get_column_letter(total_col)}{rebate_row}",
        total_col: f"={openpyxl.utils.get_column_letter(total_col)}{contract_cost_row}",
    }
    for col_idx, formula in summary_values.items():
        ws.cell(row=3, column=col_idx, value=formula)
        ws.cell(row=3, column=col_idx).font = Font(name=REPORT_NUM_FONT_NAME, bold=True, size=12, color="1F4E79")
        ws.cell(row=3, column=col_idx).alignment = Alignment(horizontal="center")
        ws.cell(row=3, column=col_idx).number_format = REPORT_NUM_FMT

    apply_sheet_font(ws)
    for row_num in row_index_by_num.values():
        apply_numeric_font_range(ws, range(start_col, diff_col + 1), row_num, row_num)
    apply_numeric_font_range(ws, range(start_col, diff_col + 1), contract_cost_row, contract_cost_row, bold=True)
    apply_numeric_font_range(ws, range(total_col - 2, total_col + 1), 3, 3, bold=True, color="1F4E79")
    ws.freeze_panes = "C6"
    return {
        "sheet_name": sheet_name,
        "row_index_by_num": row_index_by_num,
        "target_col_to_mid_col": target_col_to_mid_col,
        "data_start_row": data_start_row,
        "total_col": total_col,
        "detail_col": detail_col,
        "diff_col": diff_col,
        "publish_row": publish_row,
        "rebate_row": rebate_row,
        "contract_cost_row": contract_cost_row,
    }

def build_u8_intermediate_sheet(
    wb,
    ws_detail,
    u8_dept_data,
    dept_mapping,
):
    """
    生成 U8费用中间表：
      - 行：最终写入模板的唯一费用科目
      - 列：运营体来源部门
      - 供人工按原始U8列横向核对
      - 供部门明细按目标列汇总取数
    """
    from openpyxl.styles import Alignment, Font, PatternFill, Border, Side

    sheet_name = "U8费用中间表"
    if sheet_name in wb.sheetnames:
        wb.remove(wb[sheet_name])
    ws = wb.create_sheet(sheet_name)

    thin = Side(style="thin", color="D7E3F0")
    double_side = Side(style="double", color="7A8AA0")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    total_border = Border(left=thin, right=thin, top=thin, bottom=double_side)
    title_fill = PatternFill("solid", fgColor="EAF2FB")
    header_fill = PatternFill("solid", fgColor="1F4E79")
    warn_fill = PatternFill("solid", fgColor="FFF4E5")
    stripe_fill = PatternFill("solid", fgColor="FAFCFE")

    ws.merge_cells("A1:Z1")
    ws["A1"] = "U8费用中间态明细"
    ws["A1"].font = Font(name=REPORT_FONT_NAME, bold=True, size=14, color="1F4E79")
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center")
    ws["A1"].fill = title_fill

    operating_depts = []
    for dept_name in sorted(u8_dept_data.keys()):
        settlement_col = str(dept_mapping.get(dept_name, "") or "").strip().upper()
        if not settlement_col or settlement_col in NON_OPERATING_SETTLEMENT_COLS:
            continue
        operating_depts.append((dept_name, settlement_col))

    row_defs = []
    for row_num in U8_WRITE_ROWS:
        fee_name = ws_detail.cell(row=row_num, column=1).value
        row_defs.append((row_num, str(fee_name or f"Row{row_num}")))

    ws.column_dimensions["A"].width = 22
    ws.column_dimensions["B"].width = 10
    start_col = 3
    for offset, (dept_name, _) in enumerate(operating_depts):
        col_idx = start_col + offset
        col_letter = openpyxl.utils.get_column_letter(col_idx)
        ws.column_dimensions[col_letter].width = max(14, min(24, len(str(dept_name)) + 2))
    total_col = start_col + len(operating_depts)
    ai_col = total_col + 1
    diff_col = ai_col + 1
    ws.column_dimensions[openpyxl.utils.get_column_letter(total_col)].width = 14
    ws.column_dimensions[openpyxl.utils.get_column_letter(ai_col)].width = 14
    ws.column_dimensions[openpyxl.utils.get_column_letter(diff_col)].width = 12

    summary_labels = ["来源总额", "未落表金额", "来源部门数"]
    for idx, label in enumerate(summary_labels, start=total_col - 2):
        ws.cell(row=2, column=idx, value=label).font = Font(bold=True, color="5B6B7A")
        ws.cell(row=2, column=idx).alignment = Alignment(horizontal="center")

    headers = ["费用名称", "行号"] + [dept for dept, _ in operating_depts] + ["来源合计", "AI列", "差额"]
    for idx, title in enumerate(headers, start=1):
        cell = ws.cell(row=4, column=idx, value=title)
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border

    ws.cell(row=5, column=1, value="模板口径").font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
    ws.cell(row=5, column=2, value="模板行").font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
    for offset, (_, settlement_col) in enumerate(operating_depts):
        cell = ws.cell(row=5, column=start_col + offset, value=settlement_col)
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border
        cell.fill = title_fill
    for col_idx in (1, 2, total_col, ai_col, diff_col):
        ws.cell(row=5, column=col_idx).border = border
        ws.cell(row=5, column=col_idx).fill = title_fill

    row_index_by_num = {}
    dept_col_indexes = {}
    total_written = 0.0
    total_unwritten = 0.0
    data_start_row = 6
    ws.row_dimensions[4].height = 34
    ws.row_dimensions[5].height = 22
    for offset, (dept_name, settlement_col) in enumerate(operating_depts):
        dept_col_indexes.setdefault(settlement_col, []).append(start_col + offset)

    for offset, (row_num, fee_name) in enumerate(row_defs):
        excel_row = data_start_row + offset
        row_index_by_num[row_num] = excel_row
        ws.cell(row=excel_row, column=1, value=fee_name)
        ws.cell(row=excel_row, column=2, value=row_num)

        row_total = 0.0
        for dept_offset, (dept_name, _) in enumerate(operating_depts):
            col_idx = start_col + dept_offset
            amount = 0.0
            for account, account_row in ACCOUNT_TO_ROW.items():
                if account_row != row_num:
                    continue
                amount += safe_num(u8_dept_data.get(dept_name, {}).get(account, 0))
            ws.cell(row=excel_row, column=col_idx, value=amount if abs(amount) > 0.0 else None)
            ws.cell(row=excel_row, column=col_idx).number_format = REPORT_NUM_FMT
            if abs(amount) > 0.0:
                set_numeric_font(ws.cell(row=excel_row, column=col_idx))
            row_total += amount

        total_written += row_total
        ws.cell(row=excel_row, column=total_col, value=row_total)
        ws.cell(row=excel_row, column=ai_col, value=f"='部门明细'!AI{row_num}")
        ws.cell(row=excel_row, column=diff_col, value=f"={openpyxl.utils.get_column_letter(ai_col)}{excel_row}-{openpyxl.utils.get_column_letter(total_col)}{excel_row}")
        for col_idx in (total_col, ai_col, diff_col):
            ws.cell(row=excel_row, column=col_idx).number_format = REPORT_NUM_FMT
            set_numeric_font(ws.cell(row=excel_row, column=col_idx))

        for col in range(1, diff_col + 1):
            ws.cell(row=excel_row, column=col).border = border
            if col in (1, 2):
                ws.cell(row=excel_row, column=col).fill = title_fill
            elif offset % 2 == 1:
                ws.cell(row=excel_row, column=col).fill = stripe_fill
            ws.cell(row=excel_row, column=col).alignment = Alignment(horizontal="right" if col >= start_col else "left")

    data_end_row = data_start_row + len(row_defs) - 1
    dept_total_row = data_end_row + 1
    ws.cell(row=dept_total_row, column=1, value="部门列合计").font = Font(name=REPORT_FONT_NAME, bold=True)
    for col_idx in range(start_col, total_col):
        col_letter = openpyxl.utils.get_column_letter(col_idx)
        ws.cell(row=dept_total_row, column=col_idx, value=f"=SUM({col_letter}{data_start_row}:{col_letter}{data_end_row})").font = Font(name=REPORT_FONT_NAME, bold=True)
        ws.cell(row=dept_total_row, column=col_idx).number_format = REPORT_NUM_FMT
        set_numeric_font(ws.cell(row=dept_total_row, column=col_idx), bold=True)
    for col_idx in range(1, diff_col + 1):
        ws.cell(row=dept_total_row, column=col_idx).border = total_border
        ws.cell(row=dept_total_row, column=col_idx).fill = title_fill

    total_row = dept_total_row + 1
    ws.cell(row=total_row, column=1, value="来源合计").font = Font(name=REPORT_FONT_NAME, bold=True)
    total_letter = openpyxl.utils.get_column_letter(total_col)
    ai_letter = openpyxl.utils.get_column_letter(ai_col)
    diff_letter = openpyxl.utils.get_column_letter(diff_col)
    ws.cell(row=total_row, column=total_col, value=f"=SUM({total_letter}{data_start_row}:{total_letter}{data_end_row})").font = Font(name=REPORT_FONT_NAME, bold=True, underline="doubleAccounting")
    ws.cell(row=total_row, column=ai_col, value=f"=SUM({ai_letter}{data_start_row}:{ai_letter}{data_end_row})").font = Font(name=REPORT_FONT_NAME, bold=True, underline="doubleAccounting")
    ws.cell(row=total_row, column=diff_col, value=f"={ai_letter}{total_row}-{total_letter}{total_row}").font = Font(name=REPORT_FONT_NAME, bold=True, underline="doubleAccounting")
    for col_idx in range(1, diff_col + 1):
        ws.cell(row=total_row, column=col_idx).border = total_border
        ws.cell(row=total_row, column=col_idx).fill = header_fill
    for col_idx in (total_col, ai_col, diff_col):
        ws.cell(row=total_row, column=col_idx).number_format = REPORT_NUM_FMT
        set_numeric_font(ws.cell(row=total_row, column=col_idx), bold=True, color="FFFFFF", underline="doubleAccounting")
    ws.cell(row=total_row, column=1).font = Font(name=REPORT_FONT_NAME, bold=True, color="FFFFFF")

    # Count any filtered amount that still has no template row.
    for dept_name, settlement_col in operating_depts:
        dept_expenses = u8_dept_data.get(dept_name, {})
        for account, amount in dept_expenses.items():
            row_num = ACCOUNT_TO_ROW.get(account, 0)
            if row_num not in row_index_by_num:
                total_unwritten += safe_num(amount)

    ws.cell(row=3, column=total_col - 2, value=total_written)
    ws.cell(row=3, column=total_col - 1, value=total_unwritten)
    ws.cell(row=3, column=total_col, value=len(operating_depts))
    for col_idx in range(total_col - 2, total_col + 1):
        ws.cell(row=3, column=col_idx).font = Font(bold=True, size=12, color="1F4E79")
        ws.cell(row=3, column=col_idx).alignment = Alignment(horizontal="center")
        if col_idx != total_col:
            ws.cell(row=3, column=col_idx).number_format = "#,##0.00"
            set_numeric_font(ws.cell(row=3, column=col_idx), bold=True, color="1F4E79")
    set_numeric_font(ws.cell(row=3, column=total_col), bold=True, color="1F4E79")

    if total_unwritten:
        note_row = total_row + 2
        ws.cell(row=note_row, column=1, value="提示").font = Font(name=REPORT_FONT_NAME, bold=True, color="9C6500")
        ws.cell(row=note_row, column=2, value="存在已筛选金额未匹配模板写入行，请优先处理。")
        for col_idx in range(1, diff_col + 1):
            ws.cell(row=note_row, column=col_idx).fill = warn_fill
            ws.cell(row=note_row, column=col_idx).border = border

    apply_sheet_font(ws)
    apply_numeric_font_range(ws, range(start_col, diff_col + 1), data_start_row, data_end_row)
    apply_numeric_font_range(ws, range(start_col, total_col), dept_total_row, dept_total_row, bold=True)
    apply_numeric_font_range(
        ws,
        (total_col, ai_col, diff_col),
        total_row,
        total_row,
        bold=True,
        color="FFFFFF",
        underline="doubleAccounting",
    )
    apply_numeric_font_range(ws, range(total_col - 2, total_col + 1), 3, 3, bold=True, color="1F4E79")
    for col_idx in range(1, diff_col + 1):
        if ws.cell(row=total_row, column=col_idx).value is not None:
            ws.cell(row=total_row, column=col_idx).font = ws.cell(row=total_row, column=col_idx).font.copy(color="FFFFFF")
    ws.freeze_panes = "C6"
    return {
        "sheet_name": sheet_name,
        "row_index_by_num": row_index_by_num,
        "dept_col_indexes": dept_col_indexes,
        "data_start_row": data_start_row,
        "data_end_row": data_end_row,
        "total_col": total_col,
        "ai_col": ai_col,
        "diff_col": diff_col,
        "total_row": total_row,
    }


def build_payroll_intermediate_sheet(
    wb,
    ws_detail,
    payroll_raw,
):
    """
    生成 法人表中间表：
      - 行：提成/工资/裁撤成本/社保/奖惩基金
      - 列：法人表映射后的目标列（业务部门 + 职能部门）
      - 供部门明细按目标单元格逐格引用
      - 供人工核对法人表来源 -> 中间态 -> 部门明细
    """
    from openpyxl.styles import Alignment, Font, PatternFill, Border, Side

    sheet_name = "法人表中间表"
    if sheet_name in wb.sheetnames:
        wb.remove(wb[sheet_name])
    ws = wb.create_sheet(sheet_name)

    thin = Side(style="thin", color="D7E3F0")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    title_fill = PatternFill("solid", fgColor="EAF2FB")
    header_fill = PatternFill("solid", fgColor="1F4E79")
    section_fill = PatternFill("solid", fgColor="E8F5EE")
    stripe_fill = PatternFill("solid", fgColor="FAFCFE")

    target_data, used_depts = aggregate_payroll_by_target(payroll_raw)
    ordered_targets = list(PAYROLL_BIZ_DEPT_MAPPING.items()) + list(PAYROLL_FUNC_DEPT_MAPPING.items())
    target_cols = [col for col, _ in ordered_targets]

    total_col = 3 + len(target_cols)
    detail_col = total_col + 1
    diff_col = detail_col + 1
    end_col_letter = openpyxl.utils.get_column_letter(diff_col)

    ws.merge_cells(f"A1:{end_col_letter}1")
    ws["A1"] = "法人表中间表"
    ws["A1"].font = Font(name=REPORT_FONT_NAME, bold=True, size=14, color="1F4E79")
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center")
    ws["A1"].fill = title_fill

    ws.column_dimensions["A"].width = 18
    ws.column_dimensions["B"].width = 10
    for offset, (_, (display_name, _)) in enumerate(ordered_targets, start=3):
        col_letter = openpyxl.utils.get_column_letter(offset)
        ws.column_dimensions[col_letter].width = max(14, min(18, len(display_name) + 3))
    for col_idx in (total_col, detail_col, diff_col):
        ws.column_dimensions[openpyxl.utils.get_column_letter(col_idx)].width = 14

    ws.merge_cells(start_row=4, start_column=3, end_row=4, end_column=8)
    ws.cell(row=4, column=3, value="业务部门").font = Font(name=REPORT_FONT_NAME, bold=True, color="1F4E79")
    ws.cell(row=4, column=3).fill = section_fill
    ws.cell(row=4, column=3).alignment = Alignment(horizontal="center", vertical="center")
    ws.merge_cells(start_row=4, start_column=9, end_row=4, end_column=12)
    ws.cell(row=4, column=9, value="职能部门").font = Font(name=REPORT_FONT_NAME, bold=True, color="1F4E79")
    ws.cell(row=4, column=9).fill = section_fill
    ws.cell(row=4, column=9).alignment = Alignment(horizontal="center", vertical="center")
    ws.merge_cells(start_row=4, start_column=total_col, end_row=4, end_column=diff_col)
    ws.cell(row=4, column=total_col, value="核对结果").font = Font(name=REPORT_FONT_NAME, bold=True, color="1F4E79")
    ws.cell(row=4, column=total_col).fill = section_fill
    ws.cell(row=4, column=total_col).alignment = Alignment(horizontal="center", vertical="center")
    for col_idx in range(1, diff_col + 1):
        ws.cell(row=4, column=col_idx).border = border
        if col_idx < 3:
            ws.cell(row=4, column=col_idx).fill = section_fill

    headers = ["指标名称", "模板行"] + [display_name for _, (display_name, _) in ordered_targets] + ["来源合计", "部门明细", "差额"]
    for idx, title in enumerate(headers, start=1):
        cell = ws.cell(row=5, column=idx, value=title)
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border

    ws.cell(row=6, column=1, value="来源口径").font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
    ws.cell(row=6, column=2, value="模板行").font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
    for offset, target_col in enumerate(target_cols, start=3):
        cell = ws.cell(row=6, column=offset, value=target_col)
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
        cell.fill = title_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = border
    for col_idx in (1, 2, total_col, detail_col, diff_col):
        ws.cell(row=6, column=col_idx).fill = title_fill
        ws.cell(row=6, column=col_idx).border = border

    summary_labels = ["来源工资", "来源社保", "来源部门数"]
    for idx, label in enumerate(summary_labels, start=total_col - 2):
        cell = ws.cell(row=2, column=idx, value=label)
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="5B6B7A")
        cell.alignment = Alignment(horizontal="center")

    row_index_by_num = {}
    target_col_to_mid_col = {
        target_col: openpyxl.utils.get_column_letter(col_idx)
        for col_idx, target_col in enumerate(target_cols, start=3)
    }
    data_start_row = 7
    for offset, row_num in enumerate(PAYROLL_WRITE_ROWS):
        excel_row = data_start_row + offset
        row_index_by_num[row_num] = excel_row
        ws.cell(row=excel_row, column=1, value=PAYROLL_ROW_LABELS[row_num])
        ws.cell(row=excel_row, column=2, value=row_num)

        total_refs = []
        detail_refs = []
        metric_name = PAYROLL_ROW_LABELS[row_num]
        for col_offset, target_col in enumerate(target_cols, start=3):
            value = safe_num(target_data.get(target_col, {}).get(metric_name, 0))
            cell = ws.cell(row=excel_row, column=col_offset, value=value if abs(value) > 0 else None)
            cell.number_format = REPORT_NUM_FMT
            if abs(value) > 0:
                set_numeric_font(cell)
            total_refs.append(f"{openpyxl.utils.get_column_letter(col_offset)}{excel_row}")
            detail_refs.append(f"'部门明细'!{target_col}{row_num}")

        ws.cell(row=excel_row, column=total_col, value=f"=SUM({','.join(total_refs)})")
        ws.cell(row=excel_row, column=detail_col, value=f"=SUM({','.join(detail_refs)})")
        ws.cell(row=excel_row, column=diff_col, value=f"={openpyxl.utils.get_column_letter(detail_col)}{excel_row}-{openpyxl.utils.get_column_letter(total_col)}{excel_row}")
        for col_idx in (total_col, detail_col, diff_col):
            ws.cell(row=excel_row, column=col_idx).number_format = REPORT_NUM_FMT
            set_numeric_font(ws.cell(row=excel_row, column=col_idx))

        for col_idx in range(1, diff_col + 1):
            ws.cell(row=excel_row, column=col_idx).border = border
            if col_idx in (1, 2):
                ws.cell(row=excel_row, column=col_idx).fill = title_fill
            elif offset % 2 == 1:
                ws.cell(row=excel_row, column=col_idx).fill = stripe_fill
            ws.cell(row=excel_row, column=col_idx).alignment = Alignment(horizontal="right" if col_idx >= 3 else "left")

    wage_row = row_index_by_num[27]
    social_row = row_index_by_num[29]
    ws.cell(row=3, column=total_col - 2, value=f"={openpyxl.utils.get_column_letter(total_col)}{wage_row}")
    ws.cell(row=3, column=total_col - 1, value=f"={openpyxl.utils.get_column_letter(total_col)}{social_row}")
    ws.cell(row=3, column=total_col, value=len(used_depts))
    for col_idx in range(total_col - 2, total_col + 1):
        cell = ws.cell(row=3, column=col_idx)
        cell.alignment = Alignment(horizontal="center")
        if col_idx != total_col:
            cell.number_format = REPORT_NUM_FMT
            set_numeric_font(cell, bold=True, color="1F4E79")
        else:
            cell.font = Font(name=REPORT_NUM_FONT_NAME, bold=True, size=12, color="1F4E79")

    apply_sheet_font(ws)
    apply_numeric_font_range(ws, range(3, diff_col + 1), data_start_row, data_start_row + len(PAYROLL_WRITE_ROWS) - 1)
    apply_numeric_font_range(ws, range(total_col - 2, total_col + 1), 3, 3, bold=True, color="1F4E79")
    ws.freeze_panes = "C7"
    return {
        "sheet_name": sheet_name,
        "row_index_by_num": row_index_by_num,
        "target_col_to_mid_col": target_col_to_mid_col,
        "data_start_row": data_start_row,
        "total_col": total_col,
        "detail_col": detail_col,
        "diff_col": diff_col,
        "target_cols": target_cols,
    }


def build_check_sheet(
    wb,
    ws_detail,
    year,
    month,
    monthly_revenue,
    payroll_raw,
    u8_dept_data,
    dept_mapping,
    revenue_mid_meta=None,
    payroll_mid_meta=None,
    u8_mid_meta=None,
):
    """
    生成“核对表”：
      1) 收入/成本总数核对（来源值 vs 部门明细值）
      2) 法人表写入核对（来源值 vs 部门明细值）
      3) U8费用写入核对（来源值 vs 部门明细AI列）
    """
    from openpyxl.styles import Alignment, Font, PatternFill, Border, Side

    if "核对表" in wb.sheetnames:
        wb.remove(wb["核对表"])
    ws = wb.create_sheet("核对表")

    thin = Side(style="thin", color="D7E3F0")
    double_side = Side(style="double", color="7A8AA0")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    total_border = Border(left=thin, right=thin, top=thin, bottom=double_side)
    title_fill = PatternFill("solid", fgColor="EAF2FB")
    header_fill = PatternFill("solid", fgColor="1F4E79")
    section_fill = PatternFill("solid", fgColor="E8F5EE")

    ws.column_dimensions["A"].width = 12
    ws.column_dimensions["B"].width = 28
    ws.column_dimensions["C"].width = 20
    ws.column_dimensions["D"].width = 22
    ws.column_dimensions["E"].width = 18

    ws.merge_cells("A1:F1")
    ws["A1"] = f"部门明细核对表（{year}年{month:02d}月）"
    ws["A1"].font = Font(name=REPORT_FONT_NAME, bold=True, size=14, color="1F4E79")
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center")
    ws["A1"].fill = title_fill

    ws.merge_cells("A3:D3")
    ws["A3"] = "一、收入与成本总数核对（单位：元）"
    ws["A3"].font = Font(bold=True, color="1F4E79")
    ws["A3"].fill = section_fill

    for col, title in zip(("A", "B", "C", "D"), ("指标", "来源值", "部门明细值", "差额")):
        cell = ws[f"{col}4"]
        cell.value = title
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center")
        cell.border = border

    if revenue_mid_meta:
        rev_sheet = revenue_mid_meta["sheet_name"]
        rev_total_col = openpyxl.utils.get_column_letter(revenue_mid_meta["total_col"])
        rev_detail_col = openpyxl.utils.get_column_letter(revenue_mid_meta["detail_col"])
        source_publish = f"='{rev_sheet}'!{rev_total_col}{revenue_mid_meta['publish_row']}"
        detail_publish = f"='{rev_sheet}'!{rev_detail_col}{revenue_mid_meta['publish_row']}"
        source_cost = f"='{rev_sheet}'!{rev_total_col}{revenue_mid_meta['contract_cost_row']}"
        detail_cost = f"='{rev_sheet}'!{rev_detail_col}{revenue_mid_meta['contract_cost_row']}"
    else:
        metric_map = get_revenue_metric_map(month)
        source_publish = 0.0
        source_cost = 0.0
        unique_pairs = set(REVENUE_ROW_MAPPING[6].values())
        for sheet, biz_type in unique_pairs:
            source_publish += safe_num(monthly_revenue.get((sheet, biz_type, metric_map[6]), 0))
            source_cost += safe_num(monthly_revenue.get((sheet, biz_type, "成本1"), 0))
            source_cost += safe_num(monthly_revenue.get((sheet, biz_type, "成本2"), 0))
            source_cost += safe_num(monthly_revenue.get((sheet, biz_type, "成本3"), 0))
        revenue_cols = sorted(REVENUE_ROW_MAPPING[6].keys())
        publish_terms = [f"'部门明细'!{col}6" for col in revenue_cols]
        cost_terms = []
        for col in revenue_cols:
            cost_terms.extend([f"'部门明细'!{col}10", f"'部门明细'!{col}11", f"'部门明细'!{col}12"])
        detail_publish = f"=SUM({','.join(publish_terms)})"
        detail_cost = f"=SUM({','.join(cost_terms)})"

    r1 = 5
    ws.cell(row=r1, column=1, value="发布额总数")
    ws.cell(row=r1, column=2, value=source_publish)
    ws.cell(row=r1, column=3, value=detail_publish)
    ws.cell(row=r1, column=4, value=f"=C{r1}-B{r1}")

    r2 = r1 + 1
    ws.cell(row=r2, column=1, value="合同成本总数（成本1+2+3）")
    ws.cell(row=r2, column=2, value=source_cost)
    ws.cell(row=r2, column=3, value=detail_cost)
    ws.cell(row=r2, column=4, value=f"=C{r2}-B{r2}")

    for rr in (r1, r2):
        for cc in range(1, 5):
            ws.cell(row=rr, column=cc).border = border
            ws.cell(row=rr, column=cc).alignment = Alignment(horizontal="right" if cc > 1 else "left")
        for cc in (2, 3, 4):
            ws.cell(row=rr, column=cc).number_format = REPORT_NUM_FMT
            set_numeric_font(ws.cell(row=rr, column=cc))

    r3 = r2 + 1
    ws.cell(row=r3, column=1, value="返点总数")
    if revenue_mid_meta:
        ws.cell(row=r3, column=2, value=f"='{rev_sheet}'!{rev_total_col}{revenue_mid_meta['rebate_row']}")
        ws.cell(row=r3, column=3, value=f"='{rev_sheet}'!{rev_detail_col}{revenue_mid_meta['rebate_row']}")
    else:
        rebate_terms = [f"'部门明细'!{col}9" for col in revenue_cols]
        source_rebate = 0.0
        for sheet, biz_type in unique_pairs:
            source_rebate += safe_num(monthly_revenue.get((sheet, biz_type, "返点"), 0))
        ws.cell(row=r3, column=2, value=source_rebate)
        ws.cell(row=r3, column=3, value=f"=SUM({','.join(rebate_terms)})")
    ws.cell(row=r3, column=4, value=f"=C{r3}-B{r3}")

    for rr in (r1, r2, r3):
        for cc in range(1, 5):
            ws.cell(row=rr, column=cc).border = border
            ws.cell(row=rr, column=cc).alignment = Alignment(horizontal="right" if cc > 1 else "left")
        for cc in (2, 3, 4):
            ws.cell(row=rr, column=cc).number_format = REPORT_NUM_FMT
            set_numeric_font(ws.cell(row=rr, column=cc))

    section_row = r3 + 3
    ws.merge_cells(start_row=section_row, start_column=1, end_row=section_row, end_column=5)
    ws.cell(row=section_row, column=1, value="二、U8费用写入核对（运营体+取数科目 -> AI列，单位：元）")
    ws.cell(row=section_row, column=1).font = Font(bold=True, color="1F4E79")
    ws.cell(row=section_row, column=1).fill = section_fill

    header_row = section_row + 1
    for col, title in zip(("A", "B", "C", "D", "E"), ("行号", "费用名称", "来源值（元）", "AI列金额（元）", "差额")):
        cell = ws[f"{col}{header_row}"]
        cell.value = title
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = border

    source_by_row = {row_num: 0.0 for row_num in U8_WRITE_ROWS}
    source_total = 0.0
    unmapped_source_total = 0.0
    mid_sheet_name = None
    mid_total_col = None
    if u8_mid_meta:
        mid_sheet_name = u8_mid_meta["sheet_name"]
        mid_total_col = openpyxl.utils.get_column_letter(u8_mid_meta["total_col"])
        mid_unmapped_col = openpyxl.utils.get_column_letter(u8_mid_meta["total_col"] - 1)
        for row_num in U8_WRITE_ROWS:
            mid_row = u8_mid_meta["row_index_by_num"].get(row_num)
            if mid_row:
                source_by_row[row_num] = f"='{mid_sheet_name}'!{mid_total_col}{mid_row}"
        source_total = f"='{mid_sheet_name}'!{mid_total_col}{u8_mid_meta['total_row']}"
        unmapped_source_total = f"='{mid_sheet_name}'!{mid_unmapped_col}3"
    else:
        for dept_name, dept_expenses in u8_dept_data.items():
            col = str(dept_mapping.get(dept_name, "") or "").strip().upper()
            if not col or col in NON_OPERATING_SETTLEMENT_COLS:
                continue
            for account, amount in dept_expenses.items():
                amount_num = safe_num(amount)
                source_total += amount_num
                row_num = ACCOUNT_TO_ROW.get(account, 0)
                if row_num in source_by_row:
                    source_by_row[row_num] += amount_num
                else:
                    unmapped_source_total += amount_num

    start_row = header_row + 1
    cur = start_row
    for row_num in U8_WRITE_ROWS:
        name = ws_detail.cell(row=row_num, column=1).value
        ws.cell(row=cur, column=1, value=row_num)
        ws.cell(row=cur, column=2, value=str(name or f"Row{row_num}"))
        ws.cell(row=cur, column=3, value=source_by_row.get(row_num, 0.0))
        ws.cell(row=cur, column=4, value=f"='部门明细'!AI{row_num}")
        ws.cell(row=cur, column=5, value=f"=D{cur}-C{cur}")
        ws.cell(row=cur, column=1).alignment = Alignment(horizontal="center")
        for c in (3, 4, 5):
            ws.cell(row=cur, column=c).number_format = REPORT_NUM_FMT
            set_numeric_font(ws.cell(row=cur, column=c))
        for c in range(1, 6):
            ws.cell(row=cur, column=c).border = border
        cur += 1

    sum_row = cur
    ws.cell(row=sum_row, column=2, value="运营体+取数科目加总（元）").font = Font(name=REPORT_FONT_NAME, bold=True)
    if u8_mid_meta:
        ws.cell(row=sum_row, column=3, value=f"='{mid_sheet_name}'!{mid_total_col}{u8_mid_meta['total_row']}").font = Font(name=REPORT_FONT_NAME, bold=True, underline="singleAccounting")
    else:
        ws.cell(row=sum_row, column=3, value=f"=SUM(C{start_row}:C{sum_row-1})").font = Font(name=REPORT_FONT_NAME, bold=True, underline="singleAccounting")
    ws.cell(row=sum_row, column=4, value=f"=SUM(D{start_row}:D{sum_row-1})").font = Font(name=REPORT_FONT_NAME, bold=True, underline="singleAccounting")
    ws.cell(row=sum_row, column=5, value=f"=D{sum_row}-C{sum_row}").font = Font(name=REPORT_FONT_NAME, bold=True, underline="singleAccounting")
    for c in (3, 4, 5):
        ws.cell(row=sum_row, column=c).number_format = REPORT_NUM_FMT
        set_numeric_font(ws.cell(row=sum_row, column=c), bold=True, color="FFFFFF", underline="singleAccounting")
    apply_dark_row_style(ws, sum_row, 1, 5, border=total_border, fill=header_fill, numeric_cols=(3, 4, 5), underline="singleAccounting")

    process_row = sum_row + 1
    ws.cell(row=process_row, column=2, value="取数但未匹配写入行（元）").font = Font(name=REPORT_FONT_NAME, bold=True)
    ws.cell(row=process_row, column=3, value=unmapped_source_total).font = Font(name=REPORT_FONT_NAME, bold=True)
    ws.cell(row=process_row, column=3).number_format = REPORT_NUM_FMT
    set_numeric_font(ws.cell(row=process_row, column=3), bold=True)
    apply_dark_row_style(ws, process_row, 1, 5, border=border, fill=header_fill, numeric_cols=(3,))

    total_row = process_row + 1
    ws.cell(row=total_row, column=2, value="U8有效来源总额（元）").font = Font(name=REPORT_FONT_NAME, bold=True)
    ws.cell(row=total_row, column=3, value=source_total).font = Font(name=REPORT_FONT_NAME, bold=True, underline="doubleAccounting")
    ws.cell(row=total_row, column=4, value=f"=D{sum_row}").font = Font(name=REPORT_FONT_NAME, bold=True, underline="doubleAccounting")
    ws.cell(row=total_row, column=5, value=f"=D{total_row}-C{total_row}").font = Font(name=REPORT_FONT_NAME, bold=True, underline="doubleAccounting")
    for c in (3, 4, 5):
        ws.cell(row=total_row, column=c).number_format = REPORT_NUM_FMT
        set_numeric_font(ws.cell(row=total_row, column=c), bold=True, color="FFFFFF", underline="doubleAccounting")
    apply_dark_row_style(ws, total_row, 1, 5, border=total_border, fill=header_fill, numeric_cols=(3, 4, 5), underline="doubleAccounting")

    payroll_section_row = total_row + 3
    ws.merge_cells(start_row=payroll_section_row, start_column=1, end_row=payroll_section_row, end_column=5)
    ws.cell(row=payroll_section_row, column=1, value="三、法人表写入核对（单位：元）")
    ws.cell(row=payroll_section_row, column=1).font = Font(bold=True, color="1F4E79")
    ws.cell(row=payroll_section_row, column=1).fill = section_fill

    payroll_header_row = payroll_section_row + 1
    for col, title in zip(("A", "B", "C", "D", "E"), ("行号", "指标名称", "来源值（元）", "部门明细值（元）", "差额")):
        cell = ws[f"{col}{payroll_header_row}"]
        cell.value = title
        cell.font = Font(name=REPORT_FONT_NAME, bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = border

    payroll_target_data, _ = aggregate_payroll_by_target(payroll_raw)
    payroll_source_by_row = {}
    for row_num in PAYROLL_WRITE_ROWS:
        metric_name = PAYROLL_ROW_LABELS[row_num]
        payroll_source_by_row[row_num] = sum(
            safe_num(metrics.get(metric_name, 0))
            for metrics in payroll_target_data.values()
        )
    payroll_start_row = payroll_header_row + 1
    payroll_cur = payroll_start_row
    payroll_mid_sheet = None
    payroll_total_col = None
    payroll_detail_col = None
    if payroll_mid_meta:
        payroll_mid_sheet = payroll_mid_meta["sheet_name"]
        payroll_total_col = openpyxl.utils.get_column_letter(payroll_mid_meta["total_col"])
        payroll_detail_col = openpyxl.utils.get_column_letter(payroll_mid_meta["detail_col"])
    for row_num in PAYROLL_WRITE_ROWS:
        ws.cell(row=payroll_cur, column=1, value=row_num)
        ws.cell(row=payroll_cur, column=2, value=PAYROLL_ROW_LABELS[row_num])
        if payroll_mid_meta:
            mid_row = payroll_mid_meta["row_index_by_num"][row_num]
            ws.cell(row=payroll_cur, column=3, value=f"='{payroll_mid_sheet}'!{payroll_total_col}{mid_row}")
            ws.cell(row=payroll_cur, column=4, value=f"='{payroll_mid_sheet}'!{payroll_detail_col}{mid_row}")
        else:
            ws.cell(row=payroll_cur, column=3, value=payroll_source_by_row[row_num])
            detail_terms = [f"'部门明细'!{target_col}{row_num}" for target_col in payroll_target_data.keys()]
            ws.cell(row=payroll_cur, column=4, value=f"=SUM({','.join(detail_terms)})")
        ws.cell(row=payroll_cur, column=5, value=f"=D{payroll_cur}-C{payroll_cur}")
        ws.cell(row=payroll_cur, column=1).alignment = Alignment(horizontal="center")
        for c in (3, 4, 5):
            ws.cell(row=payroll_cur, column=c).number_format = REPORT_NUM_FMT
            set_numeric_font(ws.cell(row=payroll_cur, column=c))
        for c in range(1, 6):
            ws.cell(row=payroll_cur, column=c).border = border
        payroll_cur += 1

    apply_sheet_font(ws)
    apply_numeric_font_range(ws, (2, 3, 4), r1, r3)
    apply_numeric_font_range(ws, (3, 4, 5), start_row, total_row)
    apply_numeric_font_range(ws, (3,), process_row, process_row, bold=True)
    apply_numeric_font_range(ws, (3, 4, 5), sum_row, sum_row, bold=True, color="FFFFFF", underline="singleAccounting")
    apply_numeric_font_range(ws, (3, 4, 5), total_row, total_row, bold=True, color="FFFFFF", underline="doubleAccounting")
    apply_numeric_font_range(ws, (3, 4, 5), payroll_start_row, payroll_cur - 1)
# ============================================================
BUSINESS_TYPE_TO_COL = {
    "媒体业务":   "B",
    "代运营业务": "C",
    "账号代运营": "C",
    "KOC/KOL业务": "D",
    "KOL业务":    "D",
    "KOC业务":    "D",
    "品牌":        "T",
    "新媒体营销":   "T",
    "电商":        "T",
    "传统广告":    "W",
    "培训业务":    "Y",
    "大会":        "X",
    "企业级":      "W",
}


# ============================================================
# 决算模板中发布额/合同成本/返点 的数据来源映射
# 严格按模版列布局：
#   泡泡网：B列=媒体业务, C列=账号代运营, D列=KOL/KOC业务
#   IT168：F列=媒体业务, G列=账号代运营, H列=KOL/KOC业务
#   UX：T列=品牌, U列=自媒体
#   传统/大会/培训：W/X/Y列
# ============================================================
REVENUE_ROW_MAPPING = {
    6:  {  # 发布额
        # 泡泡网 - B/C/D列
        "B": ("泡泡网", "媒体业务"),
        "C": ("泡泡网", "账号代运营"),
        "D": ("泡泡网", "KOC/KOL业务"),
        # IT168 - F/G/H列
        "F": ("IT168", "媒体业务"),
        "G": ("IT168", "账号代运营"),
        "H": ("IT168", "KOC/KOL业务"),
        # UX - T/U列
        "T": ("UX", "品牌"),
        "U": ("UX", "自媒体"),
        # ITPUB(传统/大会/培训) - W/X/Y列
        "W": ("ITPUB", "传统"),
        "X": ("ITPUB", "大会"),
        "Y": ("ITPUB", "培训"),
    },
    9:  {  # 返点
        "B": ("泡泡网", "媒体业务"),
        "C": ("泡泡网", "账号代运营"),
        "D": ("泡泡网", "KOC/KOL业务"),
        "F": ("IT168", "媒体业务"),
        "G": ("IT168", "账号代运营"),
        "H": ("IT168", "KOC/KOL业务"),
        "T": ("UX", "品牌"),
        "U": ("UX", "自媒体"),
        "W": ("ITPUB", "传统"),
        "X": ("ITPUB", "大会"),
        "Y": ("ITPUB", "培训"),
    },
    10: {  # 合同成本1
        "B": ("泡泡网", "媒体业务"),
        "C": ("泡泡网", "账号代运营"),
        "D": ("泡泡网", "KOC/KOL业务"),
        "F": ("IT168", "媒体业务"),
        "G": ("IT168", "账号代运营"),
        "H": ("IT168", "KOC/KOL业务"),
        "T": ("UX", "品牌"),
        "U": ("UX", "自媒体"),
        "W": ("ITPUB", "传统"),
        "X": ("ITPUB", "大会"),
        "Y": ("ITPUB", "培训"),
    },
    11: {  # 合同成本2
        "B": ("泡泡网", "媒体业务"),
        "C": ("泡泡网", "账号代运营"),
        "D": ("泡泡网", "KOC/KOL业务"),
        "F": ("IT168", "媒体业务"),
        "G": ("IT168", "账号代运营"),
        "H": ("IT168", "KOC/KOL业务"),
        "T": ("UX", "品牌"),
        "U": ("UX", "自媒体"),
        "W": ("ITPUB", "传统"),
        "X": ("ITPUB", "大会"),
        "Y": ("ITPUB", "培训"),
    },
    12: {  # 合同成本3
        "B": ("泡泡网", "媒体业务"),
        "C": ("泡泡网", "账号代运营"),
        "D": ("泡泡网", "KOC/KOL业务"),
        "F": ("IT168", "媒体业务"),
        "G": ("IT168", "账号代运营"),
        "H": ("IT168", "KOC/KOL业务"),
        "T": ("UX", "品牌"),
        "U": ("UX", "自媒体"),
        "W": ("ITPUB", "传统"),
        "X": ("ITPUB", "大会"),
        "Y": ("ITPUB", "培训"),
    },
}


# ============================================================
# 决算科目名 → 决算模板行号
# ============================================================
ACCOUNT_TO_ROW = {
    "工资":         27,
    "年度奖金":     29,
    "提成":         26,
    "奖惩基金":     31,   # Row31（原30，模板插行后调整）
    "社保":         29,
    "裁撤成本":     28,
    "职工福利费":   33,
    "劳务费":       16,
    "推广费":       15,
    "交际费":       17,
    "会议费":       45,
    "差旅费":       39,
    "交通费":       43,
    "车辆费用":     44,
    "通讯费":       42,
    "房租及杂费":   46,
    "办公费用":     47,
    "资产维修费":   48,
    "累计折旧":     50,
    "无形资产摊销": 51,
    "IDC费用":     52,
    "培训费":       36,
    "活动费":       18,
    "专业服务费":   49,
    "其他":         54,
    "坏账准备":     53,
    "税金及附加":   14,
    "折旧摊销":     58,
    "财务费用":     59,
    "其他税金":     60,
    "所得税":       60,
    "营业外":       61,
    "专项活动费":   37,
}


# ============================================================
# 业务类型名称标准化
# ============================================================
def normalize_biz_type(raw_type):
    t = str(raw_type).strip()
    for key in BUSINESS_TYPE_TO_COL:
        if key in t or t in key:
            return key
    return None


# ============================================================
# 发布额成本数据提取（按月）
# ============================================================
def extract_monthly_revenue(revenue_raw, year, month):
    """
    从发布额成本明细中提取指定月份的数据
    返回: {(sheet, biz_type, metric_key): amount}
    metric_key: "发布额合计", "成本1", "成本2", "成本3", "返点"
    """
    fname_candidates = list(Path(r"W:/盛拓工作/财务数据自动化/原始数据").glob("*发布额*.xls*"))
    if not fname_candidates:
        return {}
    fname = fname_candidates[0]

    xls = pd.ExcelFile(str(fname))
    result = {}

    # 发布额列: col14=1月, col15=2月（从0开始索引）
    revenue_col_idx = 14  # 1月发布额
    if month >= 2:
        revenue_col_idx = 15  # 2月发布额

    for sheet_name in xls.sheet_names:
        df = pd.read_excel(xls, sheet_name=sheet_name, header=None)

        # 合同明细区域：从Row1开始，到"合计"/"级别1"行之前
        in_detail = False
        for i in range(len(df)):
            row = df.iloc[i]
            v0 = str(row.iloc[0]) if pd.notna(row.iloc[0]) else ""
            v1 = str(row.iloc[1]) if pd.notna(row.iloc[1]) else ""

            if v0 == '合同号':
                in_detail = True
                continue
            if v0 in ['合计', '小计', '级别1', '行标签'] and in_detail:
                break
            if not in_detail or v1 in ['nan', '级别1', '']:
                continue
            if not v0 or v0 == 'nan':
                continue

            biz_type = normalize_biz_type(v1)
            if biz_type is None:
                continue

            # 提取各指标
            metrics = {
                "发布额合计": revenue_col_idx,
                "成本1":      17,
                "成本2":      18,
                "成本3":      19,
                "返点":       20,
            }
            for metric_name, col_idx in metrics.items():
                if col_idx < len(row) and pd.notna(row.iloc[col_idx]):
                    key = (sheet_name, biz_type, metric_name)
                    result[key] = result.get(key, 0) + row.iloc[col_idx]

    return result


# ============================================================
# U8费用按决算科目汇总（仅U8数据，不含法人表）
# ============================================================
def aggregate_u8_expense(u8_raw, payroll_raw_unused):
    """
    把U8费用按决算科目汇总（跨法人求和）
    注意：工资福利类科目（Row 25-34）取自法人表，这里只汇总业务费用（Row 35-53）
    u8_raw: {决算科目名: 总金额}  # 来自data_loader，已跨法人汇总
    """
    return dict(u8_raw)  # 直接返回U8汇总数据（业务费用）


# ============================================================
# 从法人表提取工资福利类费用
# ============================================================
def extract_payroll_expenses(payroll_raw):
    """
    从法人表薪资数据提取工资福利类科目（Row 25-34）
    payroll_raw: {部门名: {指标: 金额}}
    返回: {决算科目名: 总金额}
    """
    result = {
        "提成": 0,        # Row 25
        "工资": 0,        # Row 26
        "社保": 0,        # Row 27
        "培训费": 0,      # Row 28
        "工会费": 0,      # Row 29
        "奖金": 0,        # Row 30
        "福利费": 0,      # Row 31
        "劳动保护费": 0,  # Row 32
        "劳务费": 0,      # Row 33
        "招聘费": 0,      # Row 34
    }
    
    for dept, data in payroll_raw.items():
        # 工资 = 基本工资 + 绩效奖金 + 项目奖金
        result["工资"] += (data.get("求和项:当月基本工资汇总", 0) or 0)
        result["工资"] += (data.get("求和项:绩效奖金", 0) or 0)
        result["工资"] += (data.get("求和项:项目奖金", 0) or 0)
        
        # 社保 = 养老 + 失业 + 工伤 + 医疗 + 住房公积金 + 管理服务费
        result["社保"] += (data.get("求和项:养老企业", 0) or 0)
        result["社保"] += (data.get("求和项:失业企业", 0) or 0)
        result["社保"] += (data.get("求和项:工伤企业", 0) or 0)
        result["社保"] += (data.get("求和项:医疗企业", 0) or 0)
        result["社保"] += (data.get("求和项:住房公积金企业", 0) or 0)
        result["社保"] += (data.get("求和项:管理服务费", 0) or 0)
        
        # 提成
        result["提成"] += (data.get("求和项:提成", 0) or 0)
        
        # 奖金（应发工资）
        result["奖金"] += (data.get("求和项:本月应发工资", 0) or 0)
        
        # 福利费、培训费等（如果有）
        result["福利费"] += (data.get("求和项:福利费", 0) or 0)
        result["培训费"] += (data.get("求和项:培训费", 0) or 0)
        result["工会费"] += (data.get("求和项:工会费", 0) or 0)
        result["劳动保护费"] += (data.get("求和项:劳动保护费", 0) or 0)
        result["劳务费"] += (data.get("求和项:劳务费", 0) or 0)
        result["招聘费"] += (data.get("求和项:招聘费", 0) or 0)
    
    return result


# ============================================================
# 填充决算模板
# ============================================================
def fill_template(
    template_path,
    year,
    month,
    monthly_revenue,
    u8_expense,
    payroll_raw,
    u8_dept_data,
    output_path=None,
    entity_mapping_path=None,
):
    """
    把数据填入决算模板，生成月度决算Excel
    monthly_revenue: {(sheet, biz_type, metric): amount}
                     metric: 发布额1月, 发布额2月, 成本1, 成本2, 成本3, 返点
    u8_dept_data: {u8部门名: {决算科目: 金额}}  # 按部门汇总的U8费用
    """
    import yaml
    from openpyxl.utils import get_column_letter
    
    # 数据验证
    if not monthly_revenue:
        print("[警告] 发布额数据为空，请检查原始数据文件")
    if not u8_expense:
        print("[警告] U8费用数据为空")
    if not payroll_raw:
        print("[警告] 法人表薪资数据为空")
    
    wb = openpyxl.load_workbook(str(template_path))
    ws = wb['部门明细']
    
    # 定义需要小计的列范围（按业务板块）
    # 每个板块的列：开始列, 结束列, 小计列
    SUBTOTAL_RANGES = {
        'IT168': {'start': 'I', 'end': 'K', 'subtotal': 'L'},
        '泡泡网': {'start': 'E', 'end': 'G', 'subtotal': 'H'},
        'UX': {'start': 'T', 'end': 'U', 'subtotal': 'V'},
        'ITPUB': {'start': 'Z', 'end': 'AB', 'subtotal': 'AC'},
    }
    
    # 读取部门映射配置
    config_path = Path(entity_mapping_path) if entity_mapping_path else (Path(__file__).parent.parent / "config" / "entity_mapping.yaml")
    if not config_path.exists():
        raise FileNotFoundError(f"部门映射配置不存在: {config_path}")
    with open(config_path, 'r', encoding='utf-8') as f:
        config = yaml.safe_load(f)
    dept_mapping = config.get('u8_column_to_settlement_col', {})
    revenue_mid_meta = build_revenue_intermediate_sheet(
        wb=wb,
        ws_detail=ws,
        year=year,
        month=month,
        monthly_revenue=monthly_revenue,
    )
    payroll_mid_meta = build_payroll_intermediate_sheet(
        wb=wb,
        ws_detail=ws,
        payroll_raw=payroll_raw,
    )
    u8_mid_meta = build_u8_intermediate_sheet(
        wb=wb,
        ws_detail=ws,
        u8_dept_data=u8_dept_data,
        dept_mapping=dept_mapping,
    )

    def revenue_mid_formula(target_col, row_num):
        mid_col = revenue_mid_meta["target_col_to_mid_col"].get(target_col)
        mid_row = revenue_mid_meta["row_index_by_num"].get(row_num)
        if not mid_col or not mid_row:
            return 0
        return f"='{revenue_mid_meta['sheet_name']}'!{mid_col}{mid_row}"

    def u8_mid_formula(settlement_col, row_num):
        dept_cols = u8_mid_meta["dept_col_indexes"].get(settlement_col, [])
        matrix_row = u8_mid_meta["row_index_by_num"].get(row_num)
        if not dept_cols or not matrix_row:
            return 0
        terms = [
            f"'{u8_mid_meta['sheet_name']}'!{openpyxl.utils.get_column_letter(col_idx)}{matrix_row}"
            for col_idx in dept_cols
        ]
        return f"=SUM({','.join(terms)})"

    def payroll_mid_formula(target_col, row_num):
        mid_col = payroll_mid_meta["target_col_to_mid_col"].get(target_col)
        mid_row = payroll_mid_meta["row_index_by_num"].get(row_num)
        if not mid_col or not mid_row:
            return 0
        return f"='{payroll_mid_meta['sheet_name']}'!{mid_col}{mid_row}"

    revenue_metric_map = get_revenue_metric_map(month)

    # 1. 发布额/返点/合同成本（Row 6/9/10/11/12）
    for row_num, col_mapping in REVENUE_ROW_MAPPING.items():
        metric = revenue_metric_map.get(row_num)
        if not metric:
            continue
        for col_letter, (sheet, biz_type) in col_mapping.items():
            col_idx = openpyxl.utils.column_index_from_string(col_letter)
            val = monthly_revenue.get((sheet, biz_type, metric), 0) or 0
            if val != 0 and row_num == 6:
                print(f"[DEBUG] 填入 {sheet}-{biz_type}-{metric}: {val} -> {col_letter}{row_num}")
            ws.cell(row=row_num, column=col_idx, value=revenue_mid_formula(col_letter, row_num))
    # 2. 费用数据填充
    # 2a. 工资福利类科目（Row 25-34）→ 模板已有求和公式，不填充数据
    # 注意：职能部门人力成本小计列（AG）的公式会自动汇总各职能部门列
    # 只填充业务费用（Row 35-53）
    
    # 2b. 法人表写入口径 → 从法人表中间表按目标列/目标行取数
    payroll_target_cols = sorted(payroll_mid_meta["target_cols"], key=openpyxl.utils.column_index_from_string)
    for settlement_col in payroll_target_cols:
        col_idx = openpyxl.utils.column_index_from_string(settlement_col)
        for row_num in PAYROLL_WRITE_ROWS:
            ws.cell(row=row_num, column=col_idx, value=payroll_mid_formula(settlement_col, row_num))
    
    # 更新职能部门小计列AG（所有职能部门人力成本合计）
    # 小计 = 人力资源部 + 法务部 + 财务部 + 行政部 + 行政部-残疾人 + 总裁室 + 公司层面
    # 目前只填了：人力行政部->AA, 财法部->AC, 技术部->AH, 总裁室->AF
    # 其他列(AB, AD, AE)为0
    
    # 2c. 业务部门费用 → 从U8费用中间表按目标列/目标行取数
    operating_cols = sorted(
        {
            str(col).strip().upper()
            for col in dept_mapping.values()
            if str(col).strip().upper() and str(col).strip().upper() not in NON_OPERATING_SETTLEMENT_COLS
        },
        key=openpyxl.utils.column_index_from_string,
    )
    for settlement_col in operating_cols:
        col_idx = openpyxl.utils.column_index_from_string(settlement_col)
        for row_num in U8_WRITE_ROWS:
            ws.cell(row=row_num, column=col_idx, value=u8_mid_formula(settlement_col, row_num))

    # 3. 人员统计（AG列，Row65=正式员工，Row66=实习生，Row67=外包/兼职，Row68=分摊人数）
    #    AG列本身是 SUM 公式 =SUM(AA:AF)，不能被数值覆盖，只需填 AA:AF 明细
    ag_col = openpyxl.utils.column_index_from_string("AG")
    # Row65-68 的人头数据由上方 col_dept_expenses 逻辑填入，这里不再单独写 AG 列

    # 4. 生成核对表（统一核对视图）
    build_check_sheet(
        wb=wb,
        ws_detail=ws,
        year=year,
        month=month,
        monthly_revenue=monthly_revenue,
        payroll_raw=payroll_raw,
        u8_dept_data=u8_dept_data,
        dept_mapping=dept_mapping,
        revenue_mid_meta=revenue_mid_meta,
        payroll_mid_meta=payroll_mid_meta,
        u8_mid_meta=u8_mid_meta,
    )

    if revenue_mid_meta["sheet_name"] in wb.sheetnames:
        wb.active = wb.sheetnames.index(revenue_mid_meta["sheet_name"])

    # 5. 保留模版原有的小计公式，不做修改
    
    # 6. 保存（绝对不覆盖旧文件，自动加序号）
    if output_path is None:
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        base_path   = OUTPUT_DIR / f"{year}年{month:02d}月部门决算.xlsx"
        output_path = unique_path(base_path)

    wb.save(str(output_path))
    print(f"[输出] 月度决算已保存: {output_path}")
    wb.close()
    return str(output_path)


