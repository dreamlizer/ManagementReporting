# -*- coding: utf-8 -*-
"""
数据加载器（重写版）
更健壮地读取 U8运营费用、发布额成本明细、法人表
"""
import os
import pandas as pd
import openpyxl
import yaml
from pathlib import Path
import re
import json
import subprocess
from typing import Dict
from u8_rules import (
    dedupe_parent_child_dept_columns as shared_dedupe_parent_child_dept_columns,
    parse_u8_dept_code as shared_parse_u8_dept_code,
)
from rule_constants import (
    REVENUE_SOURCE_SHEETS,
    canonical_revenue_sheet_name,
    normalize_revenue_biz_type,
)
from revenue_structure import (
    RevenueStructureError,
    detect_revenue_columns,
    is_revenue_total_row,
    revenue_publish_for_month,
    revenue_ratio_for_month,
    revenue_values_from_row,
    row_text_at,
)

DEBUG_LOG = os.environ.get("ST_REPORT_DEBUG") == "1"

BASE_DIR = Path(r"W:/盛拓工作/财务数据自动化")
RAW_DIR   = BASE_DIR / "原始数据"
TEMPLATE  = BASE_DIR / "模版文件" / "决算模版-部门明细.xlsx"
DEFAULT_ENTITY_MAPPING_PATH = Path(__file__).parent.parent / "config" / "entity_mapping.yaml"


def _run_powershell_json(script: str, extra_env: Dict[str, str] | None = None):
    env = os.environ.copy()
    if extra_env:
        env.update({k: str(v) for k, v in extra_env.items()})
    result = subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip() or "PowerShell ADO execution failed")
    payload = result.stdout.strip()
    if not payload:
        return None
    return json.loads(payload)


def list_excel_sheets_via_ado(file_path: Path):
    script = r"""
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$file = $env:ST_XLS_PATH
$conn = New-Object System.Data.OleDb.OleDbConnection("Provider=Microsoft.ACE.OLEDB.12.0;Data Source=$file;Extended Properties='Excel 8.0;HDR=NO;IMEX=1';")
try {
  $conn.Open()
  $schema = $conn.GetOleDbSchemaTable([System.Data.OleDb.OleDbSchemaGuid]::Tables, $null)
  $names = @()
  foreach ($row in $schema.Rows) {
    $name = [string]$row["TABLE_NAME"]
    if ($name -like '*$' -and $name -notlike '*FilterDatabase*') {
      $names += $name.TrimEnd('$')
    }
  }
  $names | ConvertTo-Json -Compress
} finally {
  if ($conn.State -eq [System.Data.ConnectionState]::Open) { $conn.Close() }
}
"""
    data = _run_powershell_json(script, {"ST_XLS_PATH": str(file_path)})
    return data or []


def read_excel_sheet_via_ado(file_path: Path, sheet_name: str) -> pd.DataFrame:
    script = r"""
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$file = $env:ST_XLS_PATH
$sheet = $env:ST_XLS_SHEET
$conn = New-Object System.Data.OleDb.OleDbConnection("Provider=Microsoft.ACE.OLEDB.12.0;Data Source=$file;Extended Properties='Excel 8.0;HDR=NO;IMEX=1';")
try {
  $conn.Open()
  $cmd = $conn.CreateCommand()
  $cmd.CommandText = "SELECT * FROM [$sheet`$]"
  $adapter = New-Object System.Data.OleDb.OleDbDataAdapter($cmd)
  $table = New-Object System.Data.DataTable
  [void]$adapter.Fill($table)
  $rows = @()
  foreach ($row in $table.Rows) {
    $values = @()
    foreach ($col in $table.Columns) {
      $v = $row[$col.ColumnName]
      if ($v -is [System.DBNull]) {
        $values += $null
      } else {
        $values += $v
      }
    }
    $rows += ,@($values)
  }
  $rows | ConvertTo-Json -Compress -Depth 6
} finally {
  if ($conn.State -eq [System.Data.ConnectionState]::Open) { $conn.Close() }
}
"""
    rows = _run_powershell_json(script, {"ST_XLS_PATH": str(file_path), "ST_XLS_SHEET": sheet_name}) or []
    def normalize_cell(value):
        if value is None:
            return None
        if isinstance(value, str):
            text = value.strip()
            if text in {"", "-", "--", "—"}:
                return None
            if re.fullmatch(r"-?\d{1,3}(,\d{3})*(\.\d+)?", text):
                text = text.replace(",", "")
                number = float(text)
                return int(number) if number.is_integer() else number
            if re.fullmatch(r"-?\d+(\.\d+)?", text):
                number = float(text)
                return int(number) if number.is_integer() else number
        return value

    normalized_rows = []
    for row in rows:
        if isinstance(row, dict) and "value" in row:
            normalized_rows.append([normalize_cell(v) for v in row["value"]])
        else:
            normalized_rows.append([normalize_cell(v) for v in row])
    return pd.DataFrame(normalized_rows)


def parse_u8_dept_code(dept_name: str) -> str:
    """
    从U8部门表头里提取纯数字部门编码（如19、1901、22、2203）。
    常见格式：
      - "19 IT168网站金额"
      - "1901 IT168网站-编辑部金额"
      - "2203 泡泡网-销售部金额"
    """
    return shared_parse_u8_dept_code(dept_name)


def dedupe_parent_child_dept_columns(dept_columns: Dict[int, str]) -> Dict[int, str]:
    """
    去重规则：如果同一张表里既有2位父部门编码，又有对应4位子部门编码，
    则只保留2位父部门列，剔除4位子部门列，避免重复累计。
    例：保留19，剔除1901/1902/1903；保留22，剔除2201/2202/2203。
    """
    return shared_dedupe_parent_child_dept_columns(dept_columns)


# ============================================================
# 1. 发布额成本明细加载（支持按发布额占比分摊成本）
# ============================================================
def load_revenue_detail(year, month, revenue_file=None, raw_dir=None):
    """
    读取发布额成本明细，按业务板块汇总
    返回: {(sheet名, biz_type, metric): 金额}
    metric: 发布额1月, 发布额2月, 发布额合计, 成本1, 成本2, 成本3, 返点
    
    业务类型识别规则：
      - IT168、泡泡网：看"级别1"字段
      - UX：看"级别2"字段（除自媒体以外的都放在"品牌"）
      - ITPUB：看"级别3"字段
    
    成本分摊逻辑（仅1-2月）：
      1月成本 = 总成本 × (1月发布额 / 合计发布额)
      2月成本 = 总成本 × (2月发布额 / 合计发布额)
      3月及以后: 使用合计数据（不进行分摊）
    """
    raw_data_dir = Path(raw_dir) if raw_dir else RAW_DIR
    fname = Path(revenue_file) if revenue_file else None
    if fname is None:
        fname_candidates = list(raw_data_dir.glob("*发布额*.xls*"))
        fname = fname_candidates[0] if fname_candidates else None
    if not fname:
        print(f"[错误] 在 {raw_data_dir} 中未找到发布额成本明细文件（文件名需包含'发布额'）")
        return {}

    sheet_names = []
    sheet_reader = None
    try:
        xls = pd.ExcelFile(str(fname))
        sheet_names = xls.sheet_names
        sheet_reader = lambda sheet: pd.read_excel(xls, sheet_name=sheet, header=None)
    except ImportError as e:
        if fname.suffix.lower() == ".xls" and "xlrd" in str(e).lower():
            print(f"[兼容] 发布额源文件为 .xls，切换到 Windows ADO 读取: {fname.name}")
            sheet_names = list_excel_sheets_via_ado(fname)
            sheet_reader = lambda sheet: read_excel_sheet_via_ado(fname, sheet)
        else:
            raise

    result = {}
    processed_sheets = 0
    detail_rows = 0
    structure_errors = []

    for raw_sheet in sheet_names:
        df = sheet_reader(raw_sheet)
        sheet = canonical_revenue_sheet_name(raw_sheet)
        if sheet not in REVENUE_SOURCE_SHEETS:
            continue

        try:
            columns = detect_revenue_columns(df, sheet)
        except RevenueStructureError as exc:
            structure_errors.append(f"{raw_sheet}: {exc}")
            continue

        processed_sheets += 1
        metric_key = "发布额合计" if month >= 4 else f"发布额{month}月"

        summary_found = False
        for i in range(columns.header_row + 1, len(df)):
            row = df.iloc[i]
            if not is_revenue_total_row(row, columns):
                continue
            values = revenue_values_from_row(row, columns)
            ratio = revenue_ratio_for_month(values, month)
            publish = revenue_publish_for_month(values, month)
            result[(sheet, "all", metric_key)] = publish
            result[(sheet, "all", "成本1")] = values["cost1"] if month >= 4 else values["cost1"] * ratio
            result[(sheet, "all", "成本2")] = values["cost2"] if month >= 4 else values["cost2"] * ratio
            result[(sheet, "all", "成本3")] = values["cost3"] if month >= 4 else values["cost3"] * ratio
            result[(sheet, "all", "返点")] = values["rebate"] if month >= 4 else values["rebate"] * ratio
            print(
                f"  [发布额] {sheet}: 1月={values['rev_1']:,.0f}, 2月={values['rev_2']:,.0f}, "
                f"3月={values['rev_3']:,.0f}, 成本分摊={values['cost1'] + values['cost2'] + values['cost3']:,.0f}"
            )
            summary_found = True
            break
        if not summary_found:
            structure_errors.append(f"{raw_sheet}: 未找到“合计/小计”汇总行")

        for i in range(columns.header_row + 1, len(df)):
            row = df.iloc[i]
            contract_no = row_text_at(row, columns.contract_col)
            if is_revenue_total_row(row, columns):
                break
            if not contract_no or contract_no == "合同号":
                continue

            biz_type_raw = row_text_at(row, columns.biz_col)
            if not biz_type_raw:
                continue

            detail_rows += 1
            if DEBUG_LOG and detail_rows <= 5:
                print(f"  [DEBUG] {sheet} 第{i}行: 合同={contract_no}, 业务类型={biz_type_raw}")

            biz_type = normalize_revenue_biz_type(sheet, biz_type_raw)
            values = revenue_values_from_row(row, columns)
            ratio = revenue_ratio_for_month(values, month)
            publish = revenue_publish_for_month(values, month)

            result[(sheet, biz_type, metric_key)] = result.get((sheet, biz_type, metric_key), 0) + publish
            if month >= 4:
                result[(sheet, biz_type, "成本1")] = result.get((sheet, biz_type, "成本1"), 0) + values["cost1"]
                result[(sheet, biz_type, "成本2")] = result.get((sheet, biz_type, "成本2"), 0) + values["cost2"]
                result[(sheet, biz_type, "成本3")] = result.get((sheet, biz_type, "成本3"), 0) + values["cost3"]
                result[(sheet, biz_type, "返点")] = result.get((sheet, biz_type, "返点"), 0) + values["rebate"]
            else:
                result[(sheet, biz_type, "成本1")] = result.get((sheet, biz_type, "成本1"), 0) + values["cost1"] * ratio
                result[(sheet, biz_type, "成本2")] = result.get((sheet, biz_type, "成本2"), 0) + values["cost2"] * ratio
                result[(sheet, biz_type, "成本3")] = result.get((sheet, biz_type, "成本3"), 0) + values["cost3"] * ratio
                result[(sheet, biz_type, "返点")] = result.get((sheet, biz_type, "返点"), 0) + values["rebate"] * ratio

    if not processed_sheets:
        detail = "；".join(structure_errors[:4]) if structure_errors else "没有找到可识别的发布额业务工作表"
        raise RuntimeError(f"发布额成本明细无法读取：{detail}。请确认上传的是原始发布额成本明细，且保留“合同号、级别、发布额、成本、返点”等关键表头。")
    if structure_errors:
        detail = "；".join(structure_errors[:4])
        raise RuntimeError(f"发布额成本明细结构不完整：{detail}。请检查对应工作表后再重试。")
    if detail_rows == 0:
        raise RuntimeError("发布额成本明细没有读取到有效合同明细。请确认文件未被删改到只剩汇总行，且业务级别列仍有内容。")

    return result


# ============================================================
# 2. U8运营费用加载（返回：总汇总 + 按部门分）
# ============================================================
def load_u8_expense(
    year,
    month,
    u8_file=None,
    account_mapping_file=None,
    entity_mapping_file=None,
    raw_dir=None,
):
    """
    读取U8运营费用
    返回两个值:
      1. u8_total: {决算科目: 总金额} - 所有部门合计（用于AG列职能部门小计）
      2. u8_dept: {部门名: {决算科目: 金额}} - 按部门分的费用（用于各业务列）
    """
    # 根据月份精确匹配文件名，如 "U8运营费用 2月.xlsx"
    raw_data_dir = Path(raw_dir) if raw_dir else RAW_DIR
    month_str = f"{month}月"
    fname = Path(u8_file) if u8_file else None
    if fname is None:
        fname_candidates = [f for f in raw_data_dir.glob("*U8运营费用*.xlsx*")
                            if month_str in f.name and not f.name.startswith('~$')]
        fname = fname_candidates[0] if fname_candidates else None
    if not fname:
        print(f"  [警告] 在 {raw_data_dir} 中未找到 {year}年{month}月 的U8运营费用文件")
        return {}, {}

    # 科目代码 → 决算科目名
    mapping = load_account_mapping(account_mapping_file=account_mapping_file, raw_dir=raw_data_dir)
    
    # 读取部门映射配置
    config_path = Path(entity_mapping_file) if entity_mapping_file else DEFAULT_ENTITY_MAPPING_PATH
    if not config_path.exists():
        raise FileNotFoundError(f"部门映射配置不存在: {config_path}")
    with open(config_path, 'r', encoding='utf-8') as f:
        config = yaml.safe_load(f)
    dept_mapping = config.get('u8_column_to_settlement_col', {})
    sheets_to_load = config.get('u8_sheets_to_load', [])

    xls = pd.ExcelFile(str(fname))
    sheets = [s for s in xls.sheet_names if s in sheets_to_load]
    if not sheets:
        # Fallback: when configured sheet names do not match real workbook names,
        # use all sheets to avoid silent all-zero results.
        sheets = list(xls.sheet_names)
        print("  [U8] 配置sheet未匹配，已回退为读取全部sheet")

    u8_total = {}  # {决算科目: 总金额}
    u8_dept = {}   # {部门名: {决算科目: 金额}}

    for sheet in sheets:
        df = pd.read_excel(xls, sheet_name=sheet, header=None)
        # Row1 = 表头: col0=科目编码, col1=科目名称, col2=合计, col3+=各法人/部门
        
        # 找表头行
        header_row = None
        for i in range(min(5, len(df))):
            if '科目编码' in str(df.iloc[i, 0]) or '项     目' in str(df.iloc[i, 1]):
                header_row = i
                break
        if header_row is None:
            header_row = 1
        
        # 获取部门列名（从表头行），只保留配置了映射的部门
        dept_columns = {}
        header = df.iloc[header_row]
        for col_idx in range(3, len(header)):
            dept_name = str(header.iloc[col_idx]).strip()
            if dept_name and dept_name != 'nan':
                # 只处理配置了映射的部门（一级部门）
                if dept_name in dept_mapping:
                    dept_columns[col_idx] = dept_name
        if not dept_columns:
            # Fallback: when no configured department name matches current workbook,
            # use all department columns to avoid returning all-zero U8 data.
            for col_idx in range(3, len(header)):
                dept_name = str(header.iloc[col_idx]).strip()
                if dept_name and dept_name != 'nan':
                    dept_columns[col_idx] = dept_name
            print(f"  [U8] sheet={sheet} 未匹配到映射部门，已回退为读取全部部门列")

        # 父子部门去重：2位父级优先，4位子级剔除，防止重复入账
        before_cnt = len(dept_columns)
        dept_columns = dedupe_parent_child_dept_columns(dept_columns)
        after_cnt = len(dept_columns)
        if after_cnt < before_cnt:
            print(f"  [U8] sheet={sheet} 父子部门去重: {before_cnt} -> {after_cnt}")
        
        # 遍历所有数据行
        for i in range(header_row + 1, len(df)):
            row = df.iloc[i]
            code = str(row.iloc[0]) if pd.notna(row.iloc[0]) else ""
            if not code or code == "nan":
                continue
            
            final_account = mapping.get(code, None)
            if final_account is None:
                continue
            
            # 总合计：只累加配置了映射的部门列（不依赖合计列，因为合计列可能包含未配置的子部门）
            total_val = 0
            for col_idx, dept_name in dept_columns.items():
                if col_idx >= len(row):
                    continue
                dept_val = row.iloc[col_idx]
                if pd.notna(dept_val) and isinstance(dept_val, (int, float)):
                    total_val += dept_val
            if not isinstance(total_val, (int, float)):
                continue
            u8_total[final_account] = u8_total.get(final_account, 0) + total_val
            
            # 按部门分
            for col_idx, dept_name in dept_columns.items():
                if col_idx >= len(row):
                    continue
                dept_val = row.iloc[col_idx]
                if pd.notna(dept_val) and isinstance(dept_val, (int, float)) and dept_val != 0:
                    if dept_name not in u8_dept:
                        u8_dept[dept_name] = {}
                    u8_dept[dept_name][final_account] = u8_dept[dept_name].get(final_account, 0) + dept_val

    print(f"  [U8] 读取{len(sheets)}个法人，汇总{len(u8_total)}个决算科目，涉及{len(u8_dept)}个部门")
    return u8_total, u8_dept


# ============================================================
# 3. 法人表（薪资社保）加载
# ============================================================
def load_legal_entity_payroll(year, month, payroll_file=None, raw_dir=None):
    """
    读取法人表薪资数据
    返回: {部门名: {指标: 金额}}
    """
    # 根据月份精确匹配文件名，如 "法人表-2月扣个税版.xlsx"
    raw_data_dir = Path(raw_dir) if raw_dir else RAW_DIR
    month_str = f"{month}月"
    fname = Path(payroll_file) if payroll_file else None
    if fname is None:
        fname_candidates = [f for f in raw_data_dir.glob("*法人表*个税*.xlsx*") if month_str in f.name]
        fname = fname_candidates[0] if fname_candidates else None
    if not fname:
        print(f"  [警告] 在 {raw_data_dir} 中未找到 {year}年{month}月 的法人表文件（文件名需包含'法人表'和'个税'）")
        return {}

    df = pd.read_excel(str(fname), header=None)

    # 找"行标签"表头行
    header_row = None
    for i in range(min(5, len(df))):
        if str(df.iloc[i, 0]) == "行标签":
            header_row = i; break

    if header_row is None:
        return {}

    data_df = pd.read_excel(str(fname), header=header_row)
    data_df.columns = [str(c).strip() for c in data_df.columns]
    data_df = data_df.dropna(how="all")
    data_df["行标签"] = data_df["行标签"].astype(str).str.strip()

    # 汇总数值列（排除非数值）
    salary_cols = [c for c in data_df.columns if "求和项" in c or "当月" in c]
    
    # 需要排除的汇总行（这些不是实际部门）
    exclude_depts = {'总计', '正式', '临时聘用', '代理', '派遣', '实习', '直签', '成本类', '销售类', '研发类', '管理类'}
    
    result = {}
    for _, row in data_df.iterrows():
        dept = row.get("行标签", "未知")
        if dept in ["nan", "", "未知"] or dept in exclude_depts:
            continue
        # 按部门累加（同一部门可能有多行数据）
        if dept not in result:
            result[dept] = {c: 0 for c in salary_cols}
        for c in salary_cols:
            val = row.get(c, 0) or 0
            if isinstance(val, (int, float)):
                result[dept][c] = result[dept].get(c, 0) + val

    print(f"  [法人表] 读取部门: {list(result.keys())}")
    return result


# ============================================================
# 4. 科目映射表
# ============================================================
def load_account_mapping(account_mapping_file=None, raw_dir=None):
    """U8科目代码 → 决算科目名（仅返回"是否取数"为"取"的科目）"""
    raw_data_dir = Path(raw_dir) if raw_dir else RAW_DIR
    fname = Path(account_mapping_file) if account_mapping_file else (raw_data_dir / "科目对应.xlsx")
    if not fname.exists():
        return {}
    df = pd.read_excel(str(fname))
    # 原始列名：科目编码, 原始数据科目名称, 匹配决算科目, 是否取数
    df.columns = ["科目编码", "原始名称", "决算科目", "是否取数"]
    # 只保留"是否取数"为"取"的科目
    df = df[df["是否取数"] == "取"]
    df = df.dropna(subset=["科目编码", "决算科目"])
    df["科目编码"] = df["科目编码"].astype(str).str.strip()
    df["决算科目"] = df["决算科目"].astype(str).str.strip()
    print(f"  [科目对应] 取数科目数: {len(df)} (从{len(pd.read_excel(str(fname)))}条中过滤)")
    return dict(zip(df["科目编码"], df["决算科目"]))


# ============================================================
# 5. 主加载函数
# ============================================================
def load_all_data(
    year,
    month,
    revenue_file=None,
    u8_file=None,
    payroll_file=None,
    account_mapping_file=None,
    entity_mapping_file=None,
    raw_dir=None,
):
    print(f"\n{'='*50}\n加载 {year}年{month:02d}月 原始数据\n{'='*50}")
    revenue = load_revenue_detail(year, month, revenue_file=revenue_file, raw_dir=raw_dir)
    u8_expense = load_u8_expense(
        year,
        month,
        u8_file=u8_file,
        account_mapping_file=account_mapping_file,
        entity_mapping_file=entity_mapping_file,
        raw_dir=raw_dir,
    )
    payroll = load_legal_entity_payroll(year, month, payroll_file=payroll_file, raw_dir=raw_dir)
    acct_map = load_account_mapping(account_mapping_file=account_mapping_file, raw_dir=raw_dir)

    print(f"\n[汇总] 科目映射: {len(acct_map)}条  U8科目: {len(u8_expense)}条  法人表部门: {len(payroll)}个")
    return {"revenue": revenue, "u8_expense": u8_expense, "payroll": payroll, "account_map": acct_map}
