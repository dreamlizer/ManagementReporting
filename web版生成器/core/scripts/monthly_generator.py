# -*- coding: utf-8 -*-
"""
月度决算生成器
用法: python 02_monthly_generator.py 2026 3
     生成 2026年3月 月度决算
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from pathlib import Path
import shutil
import subprocess
import tempfile
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side, numbers
from copy import copy

# 导入数据处理模块
from settlement_processor import aggregate_u8_expense, fill_template, unique_path
from data_loader import (
    load_u8_expense,
    load_revenue_detail,
    load_legal_entity_payroll,
)
from settlement_processor import BASE_DIR, TEMPLATE, OUTPUT_DIR


def _find_libreoffice() -> str | None:
    env_bin = os.environ.get("LIBREOFFICE_BIN") or os.environ.get("SOFFICE_BIN")
    candidates = [
        env_bin,
        shutil.which("soffice"),
        shutil.which("libreoffice"),
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
    ]
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return str(candidate)
    return None


def _mark_workbook_for_excel_recalc(output_path: Path) -> None:
    wb = openpyxl.load_workbook(output_path)
    wb.calculation.calcMode = "auto"
    wb.calculation.fullCalcOnLoad = True
    wb.calculation.forceFullCalc = True
    wb.save(output_path)
    wb.close()


def refresh_workbook_formulas(output_path: Path) -> str:
    """Refresh formulas when LibreOffice is available; otherwise ask Excel to refresh on open."""
    _mark_workbook_for_excel_recalc(output_path)

    soffice = _find_libreoffice()
    if not soffice:
        return "marked_for_excel"

    with tempfile.TemporaryDirectory(prefix="st-report-recalc-") as tmp:
        tmp_dir = Path(tmp)
        result = subprocess.run(
            [
                soffice,
                "--headless",
                "--convert-to",
                "xlsx",
                "--outdir",
                str(tmp_dir),
                str(output_path),
            ],
            capture_output=True,
            text=True,
            timeout=120,
        )
        recalculated = tmp_dir / output_path.name
        if result.returncode != 0 or not recalculated.exists():
            message = (result.stderr or result.stdout or "LibreOffice did not produce a recalculated workbook").strip()
            raise RuntimeError(message[:300])
        shutil.copy2(recalculated, output_path)
    return "server_recalculated"


def run_monthly_settlement(
    year,
    month,
    dry_run=False,
    revenue_file=None,
    u8_file=None,
    payroll_file=None,
    template_path=None,
    output_path=None,
    account_mapping_file=None,
    entity_mapping_file=None,
    raw_dir=None,
    recalc_formulas=True,
):
    """生成指定月份的月度决算"""
    print(f"\n{'='*60}")
    print(f"生成 {year}年{month:02d}月 月度决算")
    print('='*60)

    # 1. 加载原始数据
    try:
        revenue_raw = load_revenue_detail(year, month, revenue_file=revenue_file, raw_dir=raw_dir)
        u8_total, u8_dept = load_u8_expense(
            year,
            month,
            u8_file=u8_file,
            account_mapping_file=account_mapping_file,
            entity_mapping_file=entity_mapping_file,
            raw_dir=raw_dir,
        )  # 返回：总汇总 + 按部门分
        payroll_raw = load_legal_entity_payroll(year, month, payroll_file=payroll_file, raw_dir=raw_dir)
    except Exception as e:
        print(f"[错误] 数据加载失败: {e}")
        return None
    
    # 数据完整性检查
    if not revenue_raw:
        print("[警告] 发布额数据为空，将生成功能部门数据（无业务数据）")
    if not u8_total:
        print("[警告] U8费用数据为空")
    if not payroll_raw:
        print("[警告] 法人表薪资数据为空，工资福利类科目将为0")

    # 2. 发布额数据（load_revenue_detail已按月返回正确格式）
    monthly_rev   = revenue_raw
    print(f"\n[数据] 发布额数据条目: {len(monthly_rev)}")
    preview_items = [(k, v) for k, v in monthly_rev.items() if isinstance(v, (int, float))]
    for k, v in sorted(preview_items)[:10]:
        print(f"  {k} = {v:.2f}")

    # 3. U8费用汇总
    u8_agg = aggregate_u8_expense(u8_total, payroll_raw)  # 职能部门汇总用u8_total
    print(f"\n[数据] U8费用汇总: {len(u8_agg)} 项")
    for k, v in sorted(u8_agg.items(), key=lambda x: -abs(x[1]))[:8]:
        print(f"  {k} = {v:.2f}")
    print(f"\n[数据] U8涉及部门: {len(u8_dept)} 个")

    if dry_run:
        print("\n[DRY RUN] 仅读取数据，不生成文件")
        return

    # 4. 填充决算模板
    template = Path(template_path) if template_path else TEMPLATE
    if output_path:
        output_path = Path(output_path)
        if output_path.exists():
            output_path = unique_path(output_path)
        output_path.parent.mkdir(parents=True, exist_ok=True)
    else:
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        output_path = unique_path(OUTPUT_DIR / f"{year}年{month:02d}月部门决算.xlsx")

    fill_template(
        template_path=template,
        year=year,
        month=month,
        monthly_revenue=monthly_rev,
        u8_expense=u8_total,  # 职能部门汇总用总计
        payroll_raw=payroll_raw,
        u8_dept_data=u8_dept,  # 业务部门按部门分的数据
        output_path=str(output_path),
        entity_mapping_path=entity_mapping_file,
    )

    # 5. 尝试刷新公式；无 LibreOffice 时，确保 Excel 打开文件时自动重算。
    if recalc_formulas:
        print("[公式] 准备刷新Excel公式...")
        try:
            recalc_status = refresh_workbook_formulas(output_path)
            if recalc_status == "server_recalculated":
                print("[公式] 服务端公式重算完成")
            else:
                print("[公式] 未检测到LibreOffice，已设置为Excel打开时自动重算")
        except Exception as e:
            print(f"[公式] 服务端重算未完成，已保留Excel打开时自动重算标记: {e}")

    print(f"\n{'='*60}")
    print(f"[OK] {year}年{month:02d}月月度决算完成")
    print(f"[FILE] 输出文件: {output_path}")
    print('='*60)
    return str(output_path)


if __name__ == "__main__":
    year  = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
    month = int(sys.argv[2]) if len(sys.argv) > 2 else 1
    dry   = "--dry-run" in sys.argv

    run_monthly_settlement(year, month, dry_run=dry)
