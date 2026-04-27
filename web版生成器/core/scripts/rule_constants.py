# -*- coding: utf-8 -*-
"""
Shared low-risk rule constants.

This module only centralizes duplicated constants without changing
business logic or execution flow.
"""

NON_OPERATING_SETTLEMENT_COLS = {"AA", "AC", "AF", "AH"}
U8_WRITE_ROWS = list(range(15, 19)) + [33] + list(range(36, 55)) + [58, 59]
U8_VALID_ROWS = set(U8_WRITE_ROWS)

REVENUE_SHEET_PAOPAO = "泡泡网"
REVENUE_SHEET_IT168 = "IT168"
REVENUE_SHEET_UX = "UX"
REVENUE_SHEET_ITPUB = "ITPUB"
REVENUE_SOURCE_SHEETS = {
    REVENUE_SHEET_PAOPAO,
    REVENUE_SHEET_IT168,
    REVENUE_SHEET_UX,
    REVENUE_SHEET_ITPUB,
}
REVENUE_BIZ_MEDIA = "媒体业务"
REVENUE_BIZ_ACCOUNT_OPS = "账号代运营"
REVENUE_BIZ_KOC_KOL = "KOC/KOL业务"
REVENUE_BIZ_BRAND = "品牌"
REVENUE_BIZ_SELF_MEDIA = "自媒体"
REVENUE_BIZ_TRADITIONAL = "传统"
REVENUE_BIZ_CONFERENCE = "大会"
REVENUE_BIZ_TRAINING = "培训"
REVENUE_BIZ_LEVEL_COL_BY_SHEET = {
    REVENUE_SHEET_PAOPAO: 1,
    REVENUE_SHEET_IT168: 1,
    REVENUE_SHEET_UX: 2,
    REVENUE_SHEET_ITPUB: 3,
}
REVENUE_BUSINESS_GROUPS = [
    {
        "name": REVENUE_SHEET_PAOPAO,
        "cols": ("B", "C", "D"),
        "pairs": (
            (REVENUE_SHEET_PAOPAO, REVENUE_BIZ_MEDIA),
            (REVENUE_SHEET_PAOPAO, REVENUE_BIZ_ACCOUNT_OPS),
            (REVENUE_SHEET_PAOPAO, REVENUE_BIZ_KOC_KOL),
        ),
    },
    {
        "name": REVENUE_SHEET_IT168,
        "cols": ("F", "G", "H"),
        "pairs": (
            (REVENUE_SHEET_IT168, REVENUE_BIZ_MEDIA),
            (REVENUE_SHEET_IT168, REVENUE_BIZ_ACCOUNT_OPS),
            (REVENUE_SHEET_IT168, REVENUE_BIZ_KOC_KOL),
        ),
    },
    {
        "name": REVENUE_SHEET_UX,
        "cols": ("T", "U"),
        "pairs": (
            (REVENUE_SHEET_UX, REVENUE_BIZ_BRAND),
            (REVENUE_SHEET_UX, REVENUE_BIZ_SELF_MEDIA),
        ),
    },
    {
        "name": REVENUE_SHEET_ITPUB,
        "cols": ("W", "X", "Y"),
        "pairs": (
            (REVENUE_SHEET_ITPUB, REVENUE_BIZ_TRADITIONAL),
            (REVENUE_SHEET_ITPUB, REVENUE_BIZ_CONFERENCE),
            (REVENUE_SHEET_ITPUB, REVENUE_BIZ_TRAINING),
        ),
    },
]
REVENUE_TARGET_ROWS = (6, 9, 10, 11, 12)
REVENUE_ROW_MAPPING = {
    row_num: {
        col: pair
        for group in REVENUE_BUSINESS_GROUPS
        for col, pair in zip(group["cols"], group["pairs"])
    }
    for row_num in REVENUE_TARGET_ROWS
}


def revenue_publish_metric_for_month(month: int) -> str:
    if month <= 2:
        return f"发布额{month}月"
    if month == 3:
        return "发布额3月"
    return "发布额合计"


def revenue_metric_map_for_month(month: int) -> dict[int, str]:
    return {
        6: revenue_publish_metric_for_month(month),
        9: "返点",
        10: "成本1",
        11: "成本2",
        12: "成本3",
    }


def canonical_revenue_sheet_name(name: str) -> str:
    text = str(name or "").strip()
    upper = text.upper()
    if "泡泡" in text:
        return REVENUE_SHEET_PAOPAO
    if REVENUE_SHEET_IT168 in upper:
        return REVENUE_SHEET_IT168
    if REVENUE_SHEET_ITPUB in upper:
        return REVENUE_SHEET_ITPUB
    if upper == REVENUE_SHEET_UX or REVENUE_SHEET_UX in upper:
        return REVENUE_SHEET_UX
    return text


def normalize_revenue_biz_type(sheet: str, raw: str) -> str:
    text = str(raw or "").strip()
    if sheet in (REVENUE_SHEET_IT168, REVENUE_SHEET_PAOPAO):
        upper = text.upper()
        if "媒体" in text:
            return REVENUE_BIZ_MEDIA
        if "代运营" in text or "账号代运营" in text:
            return REVENUE_BIZ_ACCOUNT_OPS
        if "KOC" in upper or "KOL" in upper:
            return REVENUE_BIZ_KOC_KOL
        return text
    if sheet == REVENUE_SHEET_UX:
        if "自媒体" in text:
            return REVENUE_BIZ_SELF_MEDIA
        return REVENUE_BIZ_BRAND
    if sheet == REVENUE_SHEET_ITPUB:
        if "传统" in text:
            return REVENUE_BIZ_TRADITIONAL
        if "大会" in text:
            return REVENUE_BIZ_CONFERENCE
        if "培训" in text or "门票" in text:
            return REVENUE_BIZ_TRAINING
        return text
    return text

PAYROLL_WRITE_ROWS = [26, 27, 28, 29, 31]
PAYROLL_ROW_LABELS = {
    26: "提成",
    27: "工资",
    28: "裁撤成本",
    29: "社保",
    31: "奖惩基金",
}
PAYROLL_BIZ_DEPT_MAPPING_BY_COL = {
    "E": ("泡泡网", ["泡泡网-编辑部", "泡泡网-销售部"]),
    "I": ("IT168", ["IT168网站-编辑部", "IT168网站-销售部", "爱极客事业部"]),
    "J": ("流量事业部", ["流量事业部"]),
    "R": ("MCN业务部", ["MCN业务部"]),
    "V": ("UX", ["新媒体营销部-编辑运营部", "新媒体营销部-销售部"]),
    "Z": ("ITPUB", ["IT企业事业部-编辑运营部", "IT企业事业部-管理部", "IT企业事业部-销售部", "IT企业事业部-技术部"]),
}
PAYROLL_FUNC_DEPT_MAPPING_BY_COL = {
    "AA": ("人力行政部", "人力行政部"),
    "AC": ("财法部", "财法部"),
    "AF": ("总裁室", "总裁室"),
    "AH": ("技术部", "技术部"),
}
PAYROLL_BUSINESS_COLS = list(PAYROLL_BIZ_DEPT_MAPPING_BY_COL.keys())
PAYROLL_FUNCTION_COLS = list(PAYROLL_FUNC_DEPT_MAPPING_BY_COL.keys())
PAYROLL_TARGET_COLS = PAYROLL_BUSINESS_COLS + PAYROLL_FUNCTION_COLS
PAYROLL_BIZ_DEPT_MAPPING = {
    label: dept_list for label, dept_list in PAYROLL_BIZ_DEPT_MAPPING_BY_COL.values()
}
PAYROLL_FUNC_DEPTS = [dept_name for _, dept_name in PAYROLL_FUNC_DEPT_MAPPING_BY_COL.values()]

PAYROLL_KEY_BASE = "求和项:当月基本工资汇总"
PAYROLL_KEY_SERVICE_PAY = "求和项:服务费（发薪）"
PAYROLL_KEY_SERVICE_PAY_ALT = "求和项:服务费(发薪）"
PAYROLL_KEY_TAX_OTHER = "求和项:税前其他"
PAYROLL_KEY_REWARD = "求和项:绩效奖金"
PAYROLL_KEY_PROJECT = "求和项:项目奖金"
PAYROLL_KEY_COMMISSION = "求和项:提成"
PAYROLL_KEY_LAYOFF = "求和项:离职补偿（不扣税）"
PAYROLL_KEY_BONUS_CURRENT = "求和项:本月应发工资"
PAYROLL_KEY_WELFARE = "求和项:福利费"
PAYROLL_KEY_TRAINING = "求和项:培训费"
PAYROLL_KEY_UNION = "求和项:工会费"
PAYROLL_KEY_LABOR_PROTECTION = "求和项:劳动保护费"
PAYROLL_KEY_LABOR_SERVICE = "求和项:劳务费"
PAYROLL_KEY_RECRUITMENT = "求和项:招聘费"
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
