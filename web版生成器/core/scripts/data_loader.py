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
    text = str(dept_name or "").strip()
    if not text or text.lower() == "nan":
        return ""
    token = text.split(" ", 1)[0].strip()
    if token.isdigit():
        return token
    m = re.match(r"^(\d{2,4})(?:\D.*)?$", text)
    return m.group(1) if m else ""


def dedupe_parent_child_dept_columns(dept_columns: Dict[int, str]) -> Dict[int, str]:
    """
    去重规则：如果同一张表里既有2位父部门编码，又有对应4位子部门编码，
    则只保留2位父部门列，剔除4位子部门列，避免重复累计。
    例：保留19，剔除1901/1902/1903；保留22，剔除2201/2202/2203。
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

    for sheet in sheet_names:
        df = sheet_reader(sheet)
        
        # 确定该sheet使用的级别字段
        # IT168、泡泡网：级别1；UX：级别2；ITPUB：级别3
        if sheet in ['IT168', '泡泡网']:
            level_col = 1  # 级别1
        elif sheet == 'UX':
            level_col = 2  # 级别2
        elif sheet == 'ITPUB':
            level_col = 3  # 级别3
        else:
            level_col = 1  # 默认使用级别1
        
        # 查找汇总行（有"合计"或"小计"）
        for i in range(len(df)):
            row = df.iloc[i]
            v0 = str(row.iloc[0]) if pd.notna(row.iloc[0]) else ""
            
            if v0 in ['合计', '小计']:
                # 提取数据
                rev_1 = float(row.iloc[12]) if len(row) > 12 and pd.notna(row.iloc[12]) else 0  # 1月发布额 (Col 12)
                rev_2 = float(row.iloc[13]) if len(row) > 13 and pd.notna(row.iloc[13]) else 0  # 2月发布额 (Col 13)
                rev_3 = float(row.iloc[14]) if len(row) > 14 and pd.notna(row.iloc[14]) else 0  # 3月发布额 (Col 14)
                rev_total = float(row.iloc[15]) if len(row) > 15 and pd.notna(row.iloc[15]) else 0  # 发布额合计 (Col 15)
                cost1 = float(row.iloc[16]) if len(row) > 16 and pd.notna(row.iloc[16]) else 0   # 成本1合计 (Col 16)
                cost2 = float(row.iloc[17]) if len(row) > 17 and pd.notna(row.iloc[17]) else 0   # 成本2合计 (Col 17)
                cost3 = float(row.iloc[18]) if len(row) > 18 and pd.notna(row.iloc[18]) else 0   # 成本3合计 (Col 18)
                rebate = float(row.iloc[19]) if len(row) > 19 and pd.notna(row.iloc[19]) else 0  # 返点合计 (Col 19)
                
                # 计算各月发布额占比
                ratio_1 = rev_1 / rev_total if rev_total > 0 else 0
                ratio_2 = rev_2 / rev_total if rev_total > 0 else 0
                ratio_3 = rev_3 / rev_total if rev_total > 0 else 0
                
                if month == 1:
                    result[(sheet, 'all', '发布额1月')] = rev_1
                    result[(sheet, 'all', '成本1')] = cost1 * ratio_1
                    result[(sheet, 'all', '成本2')] = cost2 * ratio_1
                    result[(sheet, 'all', '成本3')] = cost3 * ratio_1
                    result[(sheet, 'all', '返点')] = rebate * ratio_1
                elif month == 2:
                    result[(sheet, 'all', '发布额2月')] = rev_2
                    result[(sheet, 'all', '成本1')] = cost1 * ratio_2
                    result[(sheet, 'all', '成本2')] = cost2 * ratio_2
                    result[(sheet, 'all', '成本3')] = cost3 * ratio_2
                    result[(sheet, 'all', '返点')] = rebate * ratio_2
                elif month == 3:
                    # 3月成本 = 成本合计 × (3月发布额 / 合计发布额)
                    result[(sheet, 'all', '发布额3月')] = rev_3
                    result[(sheet, 'all', '成本1')] = cost1 * ratio_3
                    result[(sheet, 'all', '成本2')] = cost2 * ratio_3
                    result[(sheet, 'all', '成本3')] = cost3 * ratio_3
                    result[(sheet, 'all', '返点')] = rebate * ratio_3
                else:  # month >= 4，使用合计数据
                    result[(sheet, 'all', '发布额合计')] = rev_total
                    result[(sheet, 'all', '成本1')] = cost1
                    result[(sheet, 'all', '成本2')] = cost2
                    result[(sheet, 'all', '成本3')] = cost3
                    result[(sheet, 'all', '返点')] = rebate
                
                print(f"  [发布额] {sheet}: 1月={rev_1:,.0f}, 2月={rev_2:,.0f}, 3月={rev_3:,.0f}, 成本分摊={cost1+cost2+cost3:,.0f}")
                break
        
        # 遍历明细数据，按业务类型汇总，并按单个合同发布额占比分摊成本
        in_detail = False
        detail_count = 0

        for i in range(len(df)):
            row = df.iloc[i]
            v0 = str(row.iloc[0]) if pd.notna(row.iloc[0]) else ""
            
            # 找到"合同号"行，开始处理明细数据
            if v0 == '合同号':
                in_detail = True
                continue
            
            if not in_detail:
                continue
            
            # 遇到"合计"或"小计"行，结束处理
            if v0 in ['合计', '小计']:
                break
            
            # 跳过空行或无效行
            if not v0 or v0 == 'nan' or v0 == '':
                continue
            
            # 跳过标题行
            if '合同号' in v0:
                continue
            
            # 获取业务类型
            biz_type_raw = ""
            if level_col < len(row):
                biz_type_raw = str(row.iloc[level_col]) if pd.notna(row.iloc[level_col]) else ""
            
            if not biz_type_raw or biz_type_raw == 'nan' or biz_type_raw == '':
                continue
            
            # 打印调试信息（前5条）
            detail_count += 1
            if detail_count <= 5:
                print(f"  [DEBUG] {sheet} 第{i}行: 合同={v0}, 业务类型={biz_type_raw}, 级别字段=级别{level_col}")

            # 业务类型模糊匹配和标准化，匹配模版列标题
            biz_type = ""

            # 对IT168和泡泡网的业务类型标准化（看级别1）
            if sheet in ['IT168', '泡泡网']:
                if '媒体' in biz_type_raw:
                    biz_type = '媒体业务'
                elif '代运营' in biz_type_raw or '账号代运营' in biz_type_raw:
                    biz_type = '账号代运营'
                elif 'KOC' in biz_type_raw or 'KOL' in biz_type_raw:
                    biz_type = 'KOC/KOL业务'
                else:
                    biz_type = biz_type_raw

            # 对UX的特殊处理（看级别2）：除自媒体以外的都放在"品牌"
            elif sheet == 'UX':
                if '自媒体' in biz_type_raw:
                    biz_type = '自媒体'
                else:
                    biz_type = '品牌'

            # 对ITPUB的处理（看级别3）
            # 模版中W列=传统, X列=大会, Y列=培训
            # 用户要求：ITPUB的培训列(Y列)应包含"门票收入"和"培训收入"两部分
            elif sheet == 'ITPUB':
                if '传统' in biz_type_raw or '传统厂商' in biz_type_raw:
                    biz_type = '传统'
                elif '大会' in biz_type_raw:
                    biz_type = '大会'
                elif '培训' in biz_type_raw or '门票' in biz_type_raw:
                    # 培训列包含"培训收入"和"门票收入"
                    biz_type = '培训'
                else:
                    biz_type = biz_type_raw

            else:
                biz_type = biz_type_raw

            # ============================================================
            # 核心逻辑：按单个合同的发布额占比分摊成本
            # ============================================================
            # 获取该合同的发布额数据
            rev_1 = float(row.iloc[12]) if len(row) > 12 and pd.notna(row.iloc[12]) else 0  # 1月发布额 (Col 12)
            rev_2 = float(row.iloc[13]) if len(row) > 13 and pd.notna(row.iloc[13]) else 0  # 2月发布额 (Col 13)
            rev_3 = float(row.iloc[14]) if len(row) > 14 and pd.notna(row.iloc[14]) else 0  # 3月发布额 (Col 14)
            rev_total = float(row.iloc[15]) if len(row) > 15 and pd.notna(row.iloc[15]) else 0  # 发布额合计 (Col 15)

            # 获取该合同的成本数据
            cost1 = float(row.iloc[16]) if len(row) > 16 and pd.notna(row.iloc[16]) else 0   # 成本1合计 (Col 16)
            cost2 = float(row.iloc[17]) if len(row) > 17 and pd.notna(row.iloc[17]) else 0   # 成本2合计 (Col 17)
            cost3 = float(row.iloc[18]) if len(row) > 18 and pd.notna(row.iloc[18]) else 0   # 成本3合计 (Col 18)
            rebate = float(row.iloc[19]) if len(row) > 19 and pd.notna(row.iloc[19]) else 0  # 返点合计 (Col 19)

            # 计算该合同的发布额占比（用于分摊成本）
            if rev_total > 0:
                ratio_1 = rev_1 / rev_total
                ratio_2 = rev_2 / rev_total
                ratio_3 = rev_3 / rev_total
            else:
                # 如果合计为0，无法分摊，成本全归为0或按其他逻辑处理
                ratio_1 = 0
                ratio_2 = 0
                ratio_3 = 0

            # 根据请求的月份，按单个合同的发布额占比分摊成本
            if month == 1:
                # 1月成本 = 成本合计 × (1月发布额 / 合计发布额)
                result[(sheet, biz_type, '发布额1月')] = result.get((sheet, biz_type, '发布额1月'), 0) + rev_1
                result[(sheet, biz_type, '成本1')] = result.get((sheet, biz_type, '成本1'), 0) + cost1 * ratio_1
                result[(sheet, biz_type, '成本2')] = result.get((sheet, biz_type, '成本2'), 0) + cost2 * ratio_1
                result[(sheet, biz_type, '成本3')] = result.get((sheet, biz_type, '成本3'), 0) + cost3 * ratio_1
                result[(sheet, biz_type, '返点')] = result.get((sheet, biz_type, '返点'), 0) + rebate * ratio_1
            elif month == 2:
                # 2月成本 = 成本合计 × (2月发布额 / 合计发布额)
                result[(sheet, biz_type, '发布额2月')] = result.get((sheet, biz_type, '发布额2月'), 0) + rev_2
                result[(sheet, biz_type, '成本1')] = result.get((sheet, biz_type, '成本1'), 0) + cost1 * ratio_2
                result[(sheet, biz_type, '成本2')] = result.get((sheet, biz_type, '成本2'), 0) + cost2 * ratio_2
                result[(sheet, biz_type, '成本3')] = result.get((sheet, biz_type, '成本3'), 0) + cost3 * ratio_2
                result[(sheet, biz_type, '返点')] = result.get((sheet, biz_type, '返点'), 0) + rebate * ratio_2
            elif month == 3:
                # 3月成本 = 成本合计 × (3月发布额 / 合计发布额)
                result[(sheet, biz_type, '发布额3月')] = result.get((sheet, biz_type, '发布额3月'), 0) + rev_3
                result[(sheet, biz_type, '成本1')] = result.get((sheet, biz_type, '成本1'), 0) + cost1 * ratio_3
                result[(sheet, biz_type, '成本2')] = result.get((sheet, biz_type, '成本2'), 0) + cost2 * ratio_3
                result[(sheet, biz_type, '成本3')] = result.get((sheet, biz_type, '成本3'), 0) + cost3 * ratio_3
                result[(sheet, biz_type, '返点')] = result.get((sheet, biz_type, '返点'), 0) + rebate * ratio_3
            else:  # month >= 4，使用合计数据（不进行分摊）
                result[(sheet, biz_type, '发布额合计')] = result.get((sheet, biz_type, '发布额合计'), 0) + rev_total
                result[(sheet, biz_type, '成本1')] = result.get((sheet, biz_type, '成本1'), 0) + cost1
                result[(sheet, biz_type, '成本2')] = result.get((sheet, biz_type, '成本2'), 0) + cost2
                result[(sheet, biz_type, '成本3')] = result.get((sheet, biz_type, '成本3'), 0) + cost3
                result[(sheet, biz_type, '返点')] = result.get((sheet, biz_type, '返点'), 0) + rebate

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
