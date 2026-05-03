# -*- coding: utf-8 -*-
from __future__ import annotations

from typing import Any, Mapping, MutableMapping, Tuple

from rule_constants import (
    REVENUE_BIZ_ACCOUNT_OPS,
    REVENUE_BIZ_BRAND,
    REVENUE_BIZ_CONFERENCE,
    REVENUE_BIZ_KOC_KOL,
    REVENUE_BIZ_MEDIA,
    REVENUE_BIZ_SELF_MEDIA,
    REVENUE_BIZ_TRAINING,
    REVENUE_BIZ_TRADITIONAL,
    REVENUE_SHEET_IT168,
    REVENUE_SHEET_ITPUB,
    REVENUE_SHEET_PAOPAO,
    REVENUE_SHEET_UX,
)

DEMO_MODE_MANUFACTURING = "manufacturing_demo"
_META_PREFIX = "__demo_meta__"

DEMO_REVENUE_SHEET_TO_INTERNAL = {
    "智能终端整机事业部": REVENUE_SHEET_PAOPAO,
    "AI服务器模组事业部": REVENUE_SHEET_IT168,
    "工业视觉传感器事业部": REVENUE_SHEET_UX,
    "新能源控制器事业部": REVENUE_SHEET_ITPUB,
}

DEMO_REVENUE_GROUP_DISPLAY = {
    REVENUE_SHEET_PAOPAO: "智能终端整机事业部",
    REVENUE_SHEET_IT168: "AI服务器模组事业部",
    "流量事业部": "大客户解决方案部",
    "平台营销": "平台增长中心",
    "MCN业务部": "渠道生态事业部",
    "科技合计": "制造业务合计",
    REVENUE_SHEET_UX: "工业视觉传感器事业部",
    REVENUE_SHEET_ITPUB: "新能源控制器事业部",
    "职能部门": "职能支持中心",
    "公司层面": "公司公共层面",
    "集团": "集团合计",
    "合计": "集团合计",
}

DEMO_REVENUE_PAIR_DISPLAY = {
    (REVENUE_SHEET_PAOPAO, REVENUE_BIZ_MEDIA): "智能终端",
    (REVENUE_SHEET_PAOPAO, REVENUE_BIZ_ACCOUNT_OPS): "边缘计算终端",
    (REVENUE_SHEET_PAOPAO, REVENUE_BIZ_KOC_KOL): "手持设备",
    (REVENUE_SHEET_IT168, REVENUE_BIZ_MEDIA): "高密度计算",
    (REVENUE_SHEET_IT168, REVENUE_BIZ_ACCOUNT_OPS): "AI服务器",
    (REVENUE_SHEET_IT168, REVENUE_BIZ_KOC_KOL): "数据中心硬件",
    (REVENUE_SHEET_UX, REVENUE_BIZ_BRAND): "机器视觉/工业视觉",
    (REVENUE_SHEET_UX, REVENUE_BIZ_SELF_MEDIA): "智能传感",
    (REVENUE_SHEET_ITPUB, REVENUE_BIZ_TRADITIONAL): "功率控制",
    (REVENUE_SHEET_ITPUB, REVENUE_BIZ_CONFERENCE): "车规控制器",
    (REVENUE_SHEET_ITPUB, REVENUE_BIZ_TRAINING): "新能源电子",
}

DEMO_REVENUE_CATEGORY_RULES = {
    "智能终端整机事业部": (
        (("智能终端",), REVENUE_BIZ_MEDIA),
        (("边缘计算",), REVENUE_BIZ_ACCOUNT_OPS),
        (("手持",), REVENUE_BIZ_KOC_KOL),
    ),
    "AI服务器模组事业部": (
        (("高密度",), REVENUE_BIZ_MEDIA),
        (("AI服务器",), REVENUE_BIZ_ACCOUNT_OPS),
        (("数据中心",), REVENUE_BIZ_KOC_KOL),
    ),
    "工业视觉传感器事业部": (
        (("机器视觉", "工业视觉"), REVENUE_BIZ_BRAND),
        (("智能传感",), REVENUE_BIZ_SELF_MEDIA),
    ),
    "新能源控制器事业部": (
        (("功率控制",), REVENUE_BIZ_TRADITIONAL),
        (("车规控制器",), REVENUE_BIZ_CONFERENCE),
        (("新能源电子",), REVENUE_BIZ_TRAINING),
    ),
}

DEMO_REVENUE_DEFAULT_BIZ = {
    "智能终端整机事业部": REVENUE_BIZ_MEDIA,
    "AI服务器模组事业部": REVENUE_BIZ_MEDIA,
    "工业视觉传感器事业部": REVENUE_BIZ_BRAND,
    "新能源控制器事业部": REVENUE_BIZ_TRADITIONAL,
}

DEMO_SETTLEMENT_GROUP_DISPLAY_CELLS = {
    "B4": "智能终端整机事业部",
    "F4": "AI服务器模组事业部",
    "J4": "大客户解决方案部",
    "N4": "平台增长中心",
    "O4": "渠道生态事业部",
    "S4": "制造业务合计",
    "T4": "工业视觉传感器事业部",
    "W4": "新能源控制器事业部",
    "AA4": "职能支持中心",
    "AH4": "公司公共层面",
    "AI4": "集团合计",
}

DEMO_U8_SHEET_TO_INTERNAL = {
    "星矩智能装备": "盛拓优讯",
    "北京星矩智能装备科技有限公司": "盛拓优讯",
    "星矩智造销售": "盛佳",
    "北京星矩智造销售有限公司": "盛佳",
    "星矩工业视觉": "时代",
    "北京星矩工业视觉科技有限公司": "时代",
    "天津星矩精密制造": "天津盛拓优讯",
    "天津星矩精密制造有限公司": "天津盛拓优讯",
    "星矩数字控制": "盛拓互娱",
    "北京星矩数字控制技术有限公司": "盛拓互娱",
    "天津星矩新能源": "天津灵智",
    "天津星矩新能源科技有限公司": "天津灵智",
    "星矩系统集成": "北京灵智",
    "北京星矩系统集成有限公司": "北京灵智",
    "星矩网联科技": "皓辰网域",
    "北京星矩网联科技有限公司": "皓辰网域",
    "深圳星矩智能装备": "深圳分",
    "北京星矩智能装备科技有限公司深圳分公司": "深圳分",
}

DEMO_U8_DEPT_TO_INTERNAL = {
    "22 智能终端整机事业部金额": "22 泡泡网金额",
    "智能终端整机事业部": "泡泡网",
    "智能终端整机事业部-研发工程部": "泡泡网-编辑部",
    "智能终端整机事业部-销售部": "泡泡网-销售部",
    "19 AI服务器模组事业部金额": "19 IT168网站金额",
    "AI服务器模组事业部": "IT168网站",
    "AI服务器模组事业部-研发工程部": "IT168网站-编辑部",
    "AI服务器模组事业部-销售部": "IT168网站-销售部",
    "30 产品方案中心金额": "30 内容创意部金额",
    "产品方案中心": "内容创意部",
    "27 大客户解决方案部": "27 业务战略部",
    "大客户解决方案部": "流量事业部",
    "29 渠道生态事业部金额": "29 MCN业务部金额",
    "渠道生态事业部": "MCN业务部",
    "04 工业视觉传感器事业部-销售部金额": "04 新媒体营销部-销售部金额",
    "04 工业视觉传感器事业部 销售部金额": "04 新媒体营销部 销售部金额",
    "15 工业视觉传感器事业部 产品工程部金额": "15 新媒体营销部 编辑运营部金额",
    "15 工业视觉传感器事业部-产品工程部金额": "15 新媒体营销部 编辑运营部金额",
    "工业视觉传感器事业部-产品工程部": "新媒体营销部-编辑运营部",
    "工业视觉传感器事业部-销售部": "新媒体营销部-销售部",
    "02 新能源控制器事业部金额": "02 IT企业事业部金额",
    "新能源控制器事业部": "IT企业事业部",
    "新能源控制器事业部-产品工程部": "IT企业事业部-编辑运营部",
    "新能源控制器事业部-运营管理部": "IT企业事业部-管理部",
    "新能源控制器事业部-销售部": "IT企业事业部-销售部",
    "新能源控制器事业部-技术支持部": "IT企业事业部-技术部",
    "10 行政运营部金额": "10 行政部金额",
    "人力与行政部": "人力行政部",
    "财务法务部": "财法部",
    "总经理办公室": "总裁室",
    "制造技术平台部": "技术部",
}

DEMO_PAYROLL_LABEL_TO_INTERNAL = {
    "智能终端整机事业部-研发工程部": "泡泡网-编辑部",
    "智能终端整机事业部-销售部": "泡泡网-销售部",
    "AI服务器模组事业部-研发工程部": "IT168网站-编辑部",
    "AI服务器模组事业部-销售部": "IT168网站-销售部",
    "大客户解决方案部": "流量事业部",
    "渠道生态事业部": "MCN业务部",
    "工业视觉传感器事业部-产品工程部": "新媒体营销部-编辑运营部",
    "工业视觉传感器事业部-销售部": "新媒体营销部-销售部",
    "新能源控制器事业部-产品工程部": "IT企业事业部-编辑运营部",
    "新能源控制器事业部-运营管理部": "IT企业事业部-管理部",
    "新能源控制器事业部-销售部": "IT企业事业部-销售部",
    "新能源控制器事业部-技术支持部": "IT企业事业部-技术部",
    "人力与行政部": "人力行政部",
    "财务法务部": "财法部",
    "总经理办公室": "总裁室",
    "制造技术平台部": "技术部",
    "北京星矩智能装备科技有限公司": "北京盛拓优讯信息技术有限公司",
    "北京星矩智造销售有限公司": "北京盛佳广告有限公司",
    "北京星矩工业视觉科技有限公司": "北京时代优讯广告有限公司",
    "北京星矩数字控制技术有限公司": "北京盛拓互娱文化传媒有限公司",
    "北京星矩系统集成有限公司": "北京盛拓灵智信息技术有限公司",
    "北京星矩网联科技有限公司": "北京皓辰网域网络信息技术有限公司",
    "北京星矩工业视觉科技有限公司-南岭人才": "北京时代优讯广告有限公司-南方人才",
    "南岭人才": "南方人才",
    "北京星矩工业视觉科技有限公司-海岚人力": "北京时代优讯广告有限公司-上海点赞人力",
    "海岚人力": "点赞人力",
    "天津星矩精密制造有限公司-帆程人才": "天津盛拓优讯文化传媒有限公司-帆德人才",
    "帆程人才": "帆德人才",
    "北京星矩智能装备科技有限公司深圳分公司": "天津盛拓优讯文化传媒有限公司深圳分公司",
}


def _clean(value: Any) -> str:
    return str(value or "").strip()


def _meta_key(name: str) -> Tuple[str, str, str]:
    return (_META_PREFIX, name, "")


def set_revenue_meta(result: MutableMapping[Tuple[str, str, str], Any], name: str, value: Any) -> None:
    result[_meta_key(name)] = value


def get_revenue_meta(
    revenue_raw: Mapping[Tuple[str, str, str], Any],
    name: str,
    default: Any = None,
) -> Any:
    return revenue_raw.get(_meta_key(name), default)


def revenue_is_demo(revenue_raw: Mapping[Tuple[str, str, str], Any]) -> bool:
    return get_revenue_meta(revenue_raw, "mode") == DEMO_MODE_MANUFACTURING


def is_demo_revenue_workbook(sheet_names: list[str]) -> bool:
    normalized = {_clean(name) for name in sheet_names}
    return set(DEMO_REVENUE_SHEET_TO_INTERNAL).issubset(normalized)


def demo_revenue_sheet_internal(raw_sheet: Any) -> str:
    return DEMO_REVENUE_SHEET_TO_INTERNAL.get(_clean(raw_sheet), _clean(raw_sheet))


def demo_revenue_biz_type(raw_sheet: Any, raw_biz_type: Any) -> str:
    sheet = _clean(raw_sheet)
    text = _clean(raw_biz_type)
    for tokens, target in DEMO_REVENUE_CATEGORY_RULES.get(sheet, ()):
        if any(token in text for token in tokens):
            return target
    return DEMO_REVENUE_DEFAULT_BIZ.get(sheet, text)


def revenue_group_display_name(
    revenue_raw: Mapping[Tuple[str, str, str], Any],
    internal_name: str,
) -> str:
    if not revenue_is_demo(revenue_raw):
        return internal_name
    return DEMO_REVENUE_GROUP_DISPLAY.get(internal_name, internal_name)


def revenue_pair_display_name(
    revenue_raw: Mapping[Tuple[str, str, str], Any],
    sheet_name: str,
    biz_type: str,
) -> str:
    if not revenue_is_demo(revenue_raw):
        return biz_type
    return DEMO_REVENUE_PAIR_DISPLAY.get((sheet_name, biz_type), biz_type)


def demo_u8_sheet_internal_name(name: Any) -> str:
    text = _clean(name)
    return DEMO_U8_SHEET_TO_INTERNAL.get(text, text)


def demo_u8_dept_internal_name(name: Any) -> str:
    text = _clean(name)
    return DEMO_U8_DEPT_TO_INTERNAL.get(text, text)


def demo_payroll_label_internal_name(name: Any) -> str:
    text = _clean(name)
    return DEMO_PAYROLL_LABEL_TO_INTERNAL.get(text, text)
