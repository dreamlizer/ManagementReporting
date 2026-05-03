# -*- coding: utf-8 -*-
"""
Shared low-risk rule constants.

This module only centralizes duplicated constants without changing
business logic or execution flow.
"""

NON_OPERATING_SETTLEMENT_COLS = {"AA", "AC", "AF", "AH"}
U8_WRITE_ROWS = list(range(15, 19)) + [33] + list(range(36, 55)) + [58, 59]
U8_VALID_ROWS = set(U8_WRITE_ROWS)
ACCOUNT_TO_ROW = {
    "工资": 27,
    "年度奖金": 29,
    "提成": 26,
    "奖惩基金": 31,
    "社保": 29,
    "裁撤成本": 28,
    "职工福利费": 33,
    "劳务费": 16,
    "推广费": 15,
    "交际费": 17,
    "会议费": 45,
    "差旅费": 39,
    "交通费": 43,
    "车辆费用": 44,
    "通讯费": 42,
    "房租及杂费": 46,
    "办公费用": 47,
    "资产维修费": 48,
    "累计折旧": 50,
    "无形资产摊销": 51,
    "IDC费用": 52,
    "培训费": 36,
    "活动费": 18,
    "专业服务费": 49,
    "其他": 54,
    "坏账准备": 53,
    "税金及附加": 14,
    "折旧摊销": 58,
    "财务费用": 59,
    "其他税金": 60,
    "所得税": 60,
    "营业外": 61,
    "专项活动费": 37,
}
REPORT_MONTHS = tuple(range(1, 13))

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
REVENUE_COST_METRICS = ("成本1", "成本2", "成本3")
REVENUE_REBATE_METRIC = "返点"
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
        9: REVENUE_REBATE_METRIC,
        10: REVENUE_COST_METRICS[0],
        11: REVENUE_COST_METRICS[1],
        12: REVENUE_COST_METRICS[2],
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
PAYROLL_HEADCOUNT_KEY = "求和项:人数"
PAYROLL_HEADCOUNT_BY_STATUS_KEY = "__headcount_by_status"
PAYROLL_HEADCOUNT_ROWS = [65, 66, 67]
PAYROLL_HEADCOUNT_ROW_LABELS = {
    65: "正式员工人数",
    66: "实习生人数",
    67: "外包/兼职人数",
}
PAYROLL_HEADCOUNT_STATUS_TO_ROW = {
    "formal": 65,
    "intern": 66,
    "outsourced": 67,
}
PAYROLL_HEADCOUNT_STATUS_LABELS = {
    "正式": "formal",
    "实习": "intern",
    "临时聘用": "outsourced",
    "外包": "outsourced",
    "兼职": "outsourced",
    "代理": "outsourced",
    "派遣": "outsourced",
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

FINAL_SHEET_DISPLAY_ORDER = (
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
)
FINAL_TECH_DETAIL_SHEETS = FINAL_SHEET_DISPLAY_ORDER[:5]
FINAL_GROUP_COMPONENT_SHEETS = ("科技合计", "UX", "ITPUB", "职能部门", "公司层面")
FINAL_SHEET_TO_SOURCE_COL = {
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
FINAL_GROUP_SUMMARY_COL = FINAL_SHEET_TO_SOURCE_COL["集团"]
FINAL_DATA_ROWS = range(6, 74)
FINAL_VISIBLE_ROWS = range(3, 74)
FINAL_DATA_COLS = range(2, FINAL_GROUP_SUMMARY_COL + 1)
FINAL_VISIBLE_MAX_COL = FINAL_GROUP_SUMMARY_COL
FINAL_MONTH_TO_TARGET_COL = {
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
FINAL_PUBLISH_ROW = 6
FINAL_GROSS_PROFIT_ROW = 21
FINAL_LABOR_COST_ROW = 35
FINAL_OPERATING_EXPENSE_ROW = 56
FINAL_PROFIT_ROW = 63
FINAL_FORMAL_HEADCOUNT_ROW = 65
FINAL_INTERN_HEADCOUNT_ROW = 66
FINAL_OUTSOURCED_HEADCOUNT_ROW = 67
FINAL_ALLOCATED_HEADCOUNT_ROW = 68
FINAL_HEADCOUNT_ROWS = {
    FINAL_FORMAL_HEADCOUNT_ROW,
    FINAL_INTERN_HEADCOUNT_ROW,
    FINAL_OUTSOURCED_HEADCOUNT_ROW,
    FINAL_ALLOCATED_HEADCOUNT_ROW,
}
FINAL_BELOW_OPERATING_ROWS = (58, 59, 60, 61, 62)
FINAL_KEY_ROWS = {
    FINAL_PUBLISH_ROW: "发布额",
    FINAL_GROSS_PROFIT_ROW: "毛利",
    FINAL_LABOR_COST_ROW: "人力成本小计",
    FINAL_OPERATING_EXPENSE_ROW: "运营费用合计",
    FINAL_PROFIT_ROW: "利润",
}
FINAL_REQUIRED_ROW_LABELS = {
    **FINAL_KEY_ROWS,
    FINAL_FORMAL_HEADCOUNT_ROW: "正式员工人数",
    FINAL_INTERN_HEADCOUNT_ROW: "实习生人数",
    FINAL_OUTSOURCED_HEADCOUNT_ROW: "外包/兼职人数",
    FINAL_ALLOCATED_HEADCOUNT_ROW: "分摊人数",
}
FINAL_GROUP_ROLLUP_NOTE = (
    "集团口径 = 科技合计 + UX + ITPUB + 职能部门 + 公司层面；"
    "科技合计已包含泡泡网、IT168、流量事业部、平台营销、MCN业务部，"
    "所以不能把整张明细表所有行直接再相加一次。"
)
FINAL_SOURCE_LABEL_HINTS = {
    "泡泡网": ("泡泡", "智能终端整机事业部"),
    "IT168": ("IT168", "AI服务器模组事业部"),
    "流量事业部": ("流量事业部", "大客户解决方案部"),
    "平台营销": ("平台营销", "平台增长中心"),
    "MCN业务部": ("MCN", "渠道生态事业部"),
    "科技合计": ("科技合计", "制造业务合计"),
    "UX": ("UX", "工业视觉传感器事业部"),
    "ITPUB": ("ITPUB", "新能源控制器事业部"),
    "职能部门": ("职能", "职能支持中心"),
    "公司层面": ("公司层面", "公司公共层面"),
    "集团": ("合计", "集团", "集团合计"),
}
FINAL_MAIN_DEPARTMENT_SPECS = (
    {"name": "泡泡网", "col": FINAL_SHEET_TO_SOURCE_COL["泡泡网"]},
    {"name": "IT168", "col": FINAL_SHEET_TO_SOURCE_COL["IT168"]},
    {"name": "流量事业部", "col": FINAL_SHEET_TO_SOURCE_COL["流量事业部"]},
    {"name": "平台营销", "col": FINAL_SHEET_TO_SOURCE_COL["平台营销"]},
    {"name": "MCN业务部", "col": FINAL_SHEET_TO_SOURCE_COL["MCN业务部"]},
    {"name": "ITPUB", "col": FINAL_SHEET_TO_SOURCE_COL["ITPUB"]},
    {"name": "UX", "col": FINAL_SHEET_TO_SOURCE_COL["UX"]},
    {"name": "职能部门", "col": FINAL_SHEET_TO_SOURCE_COL["职能部门"]},
    {"name": "公司层面", "col": FINAL_SHEET_TO_SOURCE_COL["公司层面"]},
)
FINAL_EXECUTIVE_COLUMN_SPECS = (
    {"name": "科技合计", "col": FINAL_SHEET_TO_SOURCE_COL["科技合计"], "kind": "subtotal"},
    {"name": "ITPUB", "col": FINAL_SHEET_TO_SOURCE_COL["ITPUB"], "kind": "business"},
    {"name": "UX", "col": FINAL_SHEET_TO_SOURCE_COL["UX"], "kind": "business"},
    {"name": "职能部门", "col": FINAL_SHEET_TO_SOURCE_COL["职能部门"], "kind": "support"},
    {"name": "公司层面", "col": FINAL_SHEET_TO_SOURCE_COL["公司层面"], "kind": "support"},
    {"name": "集团合计", "col": FINAL_GROUP_SUMMARY_COL, "kind": "total"},
)
PUBLISH_REPORT_COMPONENT_COLS = (
    5,
    9,
    10,
    11,
    14,
    26,
    22,
    27,
    28,
    29,
    30,
    31,
    32,
    34,
)
PUBLISH_REPORT_SHEET_NAME = "报出版同比"
PUBLISH_REPORT_FORMAL_HEADCOUNT_ROW = 42
PUBLISH_REPORT_TEN_THOUSAND_SOURCE_CELLS = ("C3", "D3", "E3", "F3", "G3", "J3", "K3", "L3", "M3")
PUBLISH_REPORT_COLUMN_WIDTHS = {
    "B": 12.5,
    "C": 12.5,
    "D": 12.5,
    "E": 11.5,
    "F": 11.5,
    "G": 11.5,
    "H": 11.5,
    "I": 12.5,
    "J": 12.5,
    "K": 12.5,
    "L": 11.5,
    "M": 11.5,
    "Q": 12.5,
    "R": 12.5,
    "T": 12.5,
    "U": 12.5,
    "V": 12.5,
    "W": 12.5,
    "X": 12.5,
    "Y": 12.5,
    "Z": 12.5,
    "AA": 12.5,
    "AB": 12.5,
    "AC": 12.5,
}
