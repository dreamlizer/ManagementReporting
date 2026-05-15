"use client";

import { useMemo, useState } from "react";
import { ArrowIcon } from "../_components/arrow-icon";
import { BudgetHistoryModal } from "../_components/budget-history-modal";
import { HistoryModal } from "../_components/history-modal";
import { HomeIcon } from "../_components/home-icon";
import { WorkbenchAppearanceSettings, useWorkbenchAppearance } from "../_components/workbench-appearance";
import { WorkbenchFrame } from "../_components/workbench-frame";
import { ALL_MONTHS, monthSlotKey } from "../_lib/months";
import { BudgetHistorySnapshot, readBudgetFinalSnapshots } from "../_lib/budget-history";
import type { HistoryRecord } from "../_lib/history-client";
import { useTransitionRouter } from "../_lib/view-transitions";

type RateInputs = { cost1: string; cost2: string; rebate: string };
type BudgetDetail = {
  id: string;
  department: string;
  customer: string;
  businessType: string;
  annualRevenue: number;
  monthlyRevenue: number[];
};
type BudgetPayload = {
  details?: BudgetDetail[];
  departments?: string[];
  departmentMonthlyRevenue?: Record<string, number[]>;
  payrollMonthly?: Record<string, number[]>;
};
type BudgetSnapshotData = BudgetHistorySnapshot & {
  payload?: BudgetPayload | null;
  rates?: Record<string, RateInputs>;
  manualValues?: Record<string, string>;
  manualRevenueValues?: Record<string, string>;
};
type ActualOverview = {
  publishAmount: number;
  grossProfit: number;
  laborCostSubtotal: number;
  operatingExpenseTotal: number;
  profit: number;
};
type ActualMonthly = Record<"publishAmount" | "grossProfit" | "laborCostSubtotal" | "operatingExpenseTotal" | "profit", number[]>;
type MetricKey = "publish" | "direct" | "gross" | "labor" | "expense" | "profit";
type MetricRows = Record<MetricKey, number[]>;
type RollingRow = { key: MetricKey; label: string; values: number[]; section: string };

const MONTHS = [...ALL_MONTHS];
const DEFAULT_DEPARTMENTS = ["泡泡网", "IT168", "ITPUB", "UX", "SEO流量部", "平台营销"];
const DIRECT_MANUAL_KEYS = ["directDataFee", "directLabor", "directEntertainment", "directActivity"];
const EXPENSE_KEYS = [
  "training",
  "specialActivity",
  "promotion",
  "travel",
  "entertainment",
  "activity",
  "communication",
  "transport",
  "vehicle",
  "meeting",
  "rent",
  "office",
  "repair",
  "professional",
  "depreciation",
  "amortization",
  "idc",
  "badDebt",
  "other"
];
const PAYROLL_ROWS = ["工资", "社保", "绩效奖金", "税前其他", "提成", "年度奖金", "笔记本补贴", "裁撤成本"];
const ROWS: Array<{ key: MetricKey; label: string; section: string }> = [
  { key: "publish", label: "发布额", section: "收入" },
  { key: "direct", label: "直接成本", section: "成本" },
  { key: "gross", label: "毛利", section: "利润" },
  { key: "labor", label: "人力成本", section: "成本" },
  { key: "expense", label: "运营费用", section: "费用" },
  { key: "profit", label: "净利润", section: "利润" }
];

function zeroes() {
  return Array.from({ length: 12 }, () => 0);
}

function addMonths(left: number[], right: number[]) {
  return MONTHS.map((_, index) => (left[index] ?? 0) + (right[index] ?? 0));
}

function subtractMonths(left: number[], right: number[]) {
  return MONTHS.map((_, index) => (left[index] ?? 0) - (right[index] ?? 0));
}

function sumMonths(rows: number[][]) {
  return rows.reduce((total, row) => addMonths(total, row), zeroes());
}

function annual(values: number[]) {
  return values.reduce((total, value) => total + (Number(value) || 0), 0);
}

function parseAmount(raw: string | undefined) {
  const value = Number(String(raw ?? "").replace(/,/g, "").trim());
  return Number.isFinite(value) ? value : 0;
}

function parseRate(raw: string | undefined) {
  const value = Number(String(raw ?? "").replace("%", "").trim());
  return Number.isFinite(value) ? value / 100 : 0;
}

function toWan(values: number[] | undefined) {
  return MONTHS.map((_, index) => (Number(values?.[index] ?? 0) || 0) / 10000);
}

function manualMonthly(values: Record<string, string> | undefined, key: string) {
  const monthValue = parseAmount(values?.[key]) / 12;
  return MONTHS.map(() => monthValue);
}

function manualRevenueKey(department: string, month: number) {
  return `revenue:${department}:${month}`;
}

function hasValue(values: number[]) {
  return values.some((value) => Math.abs(value) > 0.0005);
}

function formatWan(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return "--";
  if (Math.abs(value) < 0.005) return "-";
  const text = Math.abs(value).toLocaleString("zh-CN", { maximumFractionDigits: 0 });
  return value < 0 ? `(${text})` : text;
}

function formatCell(value: number) {
  if (!Number.isFinite(value) || Math.abs(value) < 0.005) return "";
  const text = Math.abs(value).toLocaleString("zh-CN", { maximumFractionDigits: 2, minimumFractionDigits: 0 });
  return value < 0 ? `(${text})` : text;
}

function formatTime(value: string | undefined) {
  if (!value) return "--";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit, timeoutMessage: string) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 90_000);
  return fetch(input, { ...init, signal: controller.signal })
    .catch((error) => {
      if (error instanceof DOMException && error.name === "AbortError") throw new Error(timeoutMessage);
      throw error;
    })
    .finally(() => window.clearTimeout(timeout));
}

function taxYuanForDetail(detail: BudgetDetail, monthRevenue: number, rates: RateInputs | undefined) {
  const cost2 = monthRevenue * parseRate(rates?.cost2);
  const rebate = monthRevenue * parseRate(rates?.rebate);
  if (detail.department === "平台营销") return monthRevenue * 0.06;
  if (detail.department === "SEO流量部") return (monthRevenue - cost2) * 0.06;
  const base = monthRevenue - rebate - cost2 * 0.5;
  const extra =
    (detail.department === "泡泡网" && detail.businessType === "媒体业务") ||
    (detail.department === "IT168" && detail.businessType === "媒体业务") ||
    (detail.department === "ITPUB" && detail.businessType === "传统")
      ? monthRevenue * 0.5 * 0.015
      : 0;
  return base * 0.06 + extra;
}

function computeBudgetMetrics(snapshot: BudgetHistorySnapshot | null): MetricRows | null {
  if (!snapshot) return null;
  const data = snapshot as BudgetSnapshotData;
  const payload = data.payload ?? null;
  const rates = data.rates ?? {};
  const manualValues = data.manualValues ?? {};
  const manualRevenueValues = data.manualRevenueValues ?? {};
  const departments = payload?.departments?.length ? payload.departments : DEFAULT_DEPARTMENTS;

  const manualRevenueMonthly: Record<string, number[]> = {};
  for (const department of departments) {
    manualRevenueMonthly[department] = MONTHS.map((month) => parseAmount(manualRevenueValues[manualRevenueKey(department, month)]));
  }

  const manualDetails = departments
    .map((department) => {
      const monthlyWan = manualRevenueMonthly[department] ?? zeroes();
      if (!hasValue(monthlyWan)) return null;
      return {
        id: `manual-revenue-${department}`,
        department,
        customer: "手填收入",
        businessType: "待填成本率",
        annualRevenue: annual(monthlyWan) * 10000,
        monthlyRevenue: monthlyWan.map((value) => value * 10000)
      } satisfies BudgetDetail;
    })
    .filter(Boolean) as BudgetDetail[];
  const details = [...(payload?.details ?? []), ...manualDetails];

  const revenueRows = departments.map((department) => {
    const source = toWan(payload?.departmentMonthlyRevenue?.[department]);
    return hasValue(source) ? source : manualRevenueMonthly[department] ?? zeroes();
  });
  const publish = sumMonths(revenueRows);
  const cost1 = zeroes();
  const cost2 = zeroes();
  const rebate = zeroes();
  const tax = zeroes();

  for (const detail of details) {
    const detailRates = rates[detail.id];
    for (let index = 0; index < 12; index += 1) {
      const revenue = detail.monthlyRevenue[index] ?? 0;
      cost1[index] += (revenue * parseRate(detailRates?.cost1)) / 10000;
      cost2[index] += (revenue * parseRate(detailRates?.cost2)) / 10000;
      rebate[index] += (revenue * parseRate(detailRates?.rebate)) / 10000;
      tax[index] += taxYuanForDetail(detail, revenue, detailRates) / 10000;
    }
  }

  const directManual = sumMonths(DIRECT_MANUAL_KEYS.map((key) => manualMonthly(manualValues, key)));
  const direct = sumMonths([cost1, cost2, rebate, tax, directManual]);
  const gross = subtractMonths(publish, direct);
  const labor = toWan(payload?.payrollMonthly?.["人力成本合计"] ?? sumMonths(PAYROLL_ROWS.map((key) => payload?.payrollMonthly?.[key] ?? zeroes())));
  const expense = sumMonths(EXPENSE_KEYS.map((key) => manualMonthly(manualValues, key)));
  const profit = subtractMonths(subtractMonths(gross, labor), expense);
  if (!hasValue(publish) && snapshot.summary?.revenue !== undefined) {
    const revenue = Number(snapshot.summary.revenue) || 0;
    const margin = Number(snapshot.summary.margin) || 0;
    const payroll = Number(snapshot.summary.payroll) || 0;
    const netProfit = Number(snapshot.summary.profit) || 0;
    const fallback = (value: number) => MONTHS.map(() => value / 12);
    return {
      publish: fallback(revenue),
      direct: fallback(revenue - margin),
      gross: fallback(margin),
      labor: fallback(payroll),
      expense: fallback(margin - payroll - netProfit),
      profit: fallback(netProfit)
    };
  }
  return { publish, direct, gross, labor, expense, profit };
}

function actualMetricRows(monthly: ActualMonthly | null): MetricRows | null {
  if (!monthly) return null;
  const publish = monthly.publishAmount ?? zeroes();
  const gross = monthly.grossProfit ?? zeroes();
  return {
    publish,
    direct: subtractMonths(publish, gross),
    gross,
    labor: monthly.laborCostSubtotal ?? zeroes(),
    expense: monthly.operatingExpenseTotal ?? zeroes(),
    profit: monthly.profit ?? zeroes()
  };
}

function buildRollingRows(budget: MetricRows, actual: MetricRows, endMonth: number): RollingRow[] {
  return ROWS.map((row) => {
    const budgetValues = budget[row.key] ?? zeroes();
    const actualValues = actual[row.key] ?? zeroes();
    const values = zeroes();
    for (let index = 0; index < 12; index += 1) {
      if (index < endMonth) values[index] = actualValues[index] ?? 0;
    }
    const remainingTarget = annual(budgetValues) - annual(values.slice(0, endMonth));
    const budgetRemaining = budgetValues.slice(endMonth);
    const weightBase = annual(budgetRemaining);
    for (let index = endMonth; index < 12; index += 1) {
      values[index] =
        Math.abs(weightBase) > 0.0005
          ? remainingTarget * ((budgetValues[index] ?? 0) / weightBase)
          : remainingTarget / Math.max(1, 12 - endMonth);
    }
    return { ...row, values };
  });
}

export default function RollingBudgetPage() {
  const router = useTransitionRouter();
  const { theme, setTheme, font, setFont, appearanceReady } = useWorkbenchAppearance();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [budgetHistoryOpen, setBudgetHistoryOpen] = useState(false);
  const [budgetVersions, setBudgetVersions] = useState<BudgetHistorySnapshot[]>([]);
  const [actualRecord, setActualRecord] = useState<HistoryRecord | null>(null);
  const [actualOverview, setActualOverview] = useState<ActualOverview | null>(null);
  const [actualMonthly, setActualMonthly] = useState<ActualMonthly | null>(null);
  const [actualLoading, setActualLoading] = useState(false);
  const [budgetSnapshot, setBudgetSnapshot] = useState<BudgetHistorySnapshot | null>(null);
  const [rollingRows, setRollingRows] = useState<RollingRow[]>([]);
  const [status, setStatus] = useState("先选择已决算成果，再选择定稿预算。");

  const actualPeriod = useMemo(() => {
    if (!actualRecord) return "--";
    const endMonth = actualRecord.endMonth ?? actualRecord.month;
    return endMonth ? `${actualRecord.year}年 1~${endMonth}月` : actualRecord.periodLabel || `${actualRecord.year}年`;
  }, [actualRecord]);
  const budgetMetrics = useMemo(() => computeBudgetMetrics(budgetSnapshot), [budgetSnapshot]);
  const actualMetrics = useMemo(() => actualMetricRows(actualMonthly), [actualMonthly]);
  const canGenerate = Boolean(actualRecord && budgetSnapshot && budgetMetrics && actualMetrics && !actualLoading);
  const finalizedAt = budgetSnapshot?.finalizedAt ?? budgetSnapshot?.savedAt;

  async function syncActualMetrics(record: HistoryRecord, files: Record<string, File>) {
    const endMonth = record.endMonth ?? record.month ?? 0;
    const formData = new FormData();
    formData.append("year", String(record.year));
    for (const fileEntry of record.files) {
      const month = fileEntry.month;
      const file = files[fileEntry.key];
      if (!month || month > endMonth || !file) continue;
      formData.append(monthSlotKey(month as (typeof ALL_MONTHS)[number]), file);
    }

    setActualLoading(true);
    setActualOverview(null);
    setActualMonthly(null);
    setRollingRows([]);
    setStatus("正在读取已决算成果中的发布额、毛利和净利润...");
    try {
      const response = await fetchWithTimeout(
        "/api/rolling-budget/actual-summary",
        { method: "POST", body: formData },
        "已决算成果读取超时，请稍后再试。"
      );
      const payload = (await response.json()) as { error?: string; overview?: ActualOverview; monthly?: ActualMonthly };
      if (!response.ok || !payload.overview || !payload.monthly) throw new Error(payload.error || "已决算成果读取失败。");
      setActualOverview(payload.overview);
      setActualMonthly(payload.monthly);
      setStatus("已决算成果已读取。继续选择定稿预算后可生成滚动预测。");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "已决算成果读取失败。");
    } finally {
      setActualLoading(false);
    }
  }

  function handleActualHistory(record: HistoryRecord, files: Record<string, File>) {
    setActualRecord(record);
    void syncActualMetrics(record, files);
  }

  function openFinalBudgetHistory() {
    const versions = readBudgetFinalSnapshots();
    if (versions.length === 0) {
      setStatus("暂时没有定稿预算。请先进入预算模块，确认全年预算后点击“定稿预算”。");
      return;
    }
    setBudgetVersions(versions);
    setBudgetHistoryOpen(true);
  }

  function selectFinalBudget(snapshot: BudgetHistorySnapshot) {
    setBudgetSnapshot(snapshot);
    setBudgetHistoryOpen(false);
    setRollingRows([]);
    setStatus("定稿预算已加载。");
  }

  function buildRollingBudget() {
    if (!canGenerate || !budgetMetrics || !actualMetrics || !actualRecord) return;
    const endMonth = actualRecord.endMonth ?? actualRecord.month ?? 0;
    setRollingRows(buildRollingRows(budgetMetrics, actualMetrics, endMonth));
    setStatus("滚动预测已生成：已决算月份锁定，剩余月份按定稿预算结构重新分配。");
  }

  function exportRollingExcel() {
    if (!rollingRows.length) return;
    const table = document.querySelector(".rollingResultTable")?.outerHTML ?? "";
    const html = `<html><head><meta charset="utf-8"></head><body>${table}</body></html>`;
    const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${actualRecord?.year ?? 2026}年滚动预测.xls`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <WorkbenchFrame
      theme={theme}
      font={font}
      lang="zh-CN"
      safeTag="滚动预测 · 本地历史"
      title="更新滚动预测"
      topLeading={
        <button type="button" className="settingsBtn subtleLinkBtn homeNavBtn" onClick={() => router.push("/")}>
          <HomeIcon />
          <span>返回首页</span>
        </button>
      }
      topActions={
        <>
          <button type="button" className="settingsBtn rollingInfoBtn" onClick={() => setInfoOpen(true)}>
            滚动预测说明
          </button>
          <button type="button" className="settingsBtn" onClick={() => setSettingsOpen(true)} aria-label="打开设置">
            <span className="settingsIcon">⚙</span>
            <span>设置</span>
          </button>
        </>
      }
      mainClassName="rollingWorkbench"
      appearanceReady={appearanceReady}
    >
      <section className="panel rollingSourcePanel">
        <div className="rollingPanelHead">
          <div>
            <h2>滚动预测来源</h2>
            <p>选一份已决算累计结果，再选一份定稿预算。生成后，12 个月滚动预测会直接出现在下方。</p>
          </div>
          <div className="rollingPanelActions">
            <button type="button" className="rollingPrimaryBtn" onClick={buildRollingBudget} disabled={!canGenerate}>
              生成
              <ArrowIcon direction="right" />
            </button>
            <button type="button" className="rollingSecondaryBtn" onClick={exportRollingExcel} disabled={!rollingRows.length}>
              导出 Excel
            </button>
          </div>
        </div>

        <div className="rollingSourceGrid">
          <article className={`rollingSourceCard ${actualOverview ? "ready" : ""}`}>
            <div className="rollingSourceTop">
              <span>01</span>
              <h3>已决算成果</h3>
              <button type="button" className="rollingMiniBtn" onClick={() => setHistoryOpen(true)}>
                选历史
              </button>
            </div>
            <p>{actualRecord ? actualPeriod : "从第二阶段历史中选择已经确认的累计决算。"}</p>
            <div className="rollingMetricPair">
              <div>
                <span>累计发布额</span>
                <strong>{actualLoading ? "读取中" : `${formatWan(actualOverview?.publishAmount)} 万`}</strong>
              </div>
              <div>
                <span>累计净利润</span>
                <strong>{actualLoading ? "读取中" : `${formatWan(actualOverview?.profit)} 万`}</strong>
              </div>
            </div>
          </article>

          <article className={`rollingSourceCard ${budgetSnapshot ? "ready" : ""}`}>
            <div className="rollingSourceTop">
              <span>02</span>
              <h3>定稿预算</h3>
              <button type="button" className="rollingMiniBtn" onClick={openFinalBudgetHistory}>
                选预算
              </button>
            </div>
            <p>{budgetSnapshot ? formatTime(finalizedAt) : "从预算模块保存过的定稿版本里选择全年目标。"}</p>
            <div className="rollingMetricPair">
              <div>
                <span>全年发布额</span>
                <strong>{`${formatWan(budgetSnapshot?.summary?.revenue)} 万`}</strong>
              </div>
              <div>
                <span>全年净利润</span>
                <strong>{`${formatWan(budgetSnapshot?.summary?.profit)} 万`}</strong>
              </div>
            </div>
          </article>
        </div>

        <div className={`rollingStatus ${rollingRows.length ? "ready" : ""}`}>{status}</div>
      </section>

      {rollingRows.length ? (
        <section className="panel rollingResultPanel">
          <div className="rollingResultHead">
            <div>
              <h2>全年滚动预测</h2>
              <p>金额单位：万元。已决算月份使用实际数，后续月份按定稿预算剩余目标重新分配。</p>
            </div>
            <button type="button" className="rollingSecondaryBtn" onClick={exportRollingExcel}>
              导出 Excel
            </button>
          </div>
          <div className="rollingTableWrap">
            <table className="rollingResultTable">
              <thead>
                <tr>
                  <th>科目</th>
                  {MONTHS.map((month) => (
                    <th key={month} className={month <= (actualRecord?.endMonth ?? actualRecord?.month ?? 0) ? "actualMonth" : ""}>
                      {month}月
                    </th>
                  ))}
                  <th>合计</th>
                </tr>
              </thead>
              <tbody>
                {rollingRows.map((row) => (
                  <tr key={row.key} className={row.key === "profit" || row.key === "gross" ? "resultRow" : ""}>
                    <th>
                      <span>{row.label}</span>
                      <em>{row.section}</em>
                    </th>
                    {row.values.map((value, index) => (
                      <td key={index} className={value < 0 ? "negative" : ""}>
                        {formatCell(value)}
                      </td>
                    ))}
                    <td className={annual(row.values) < 0 ? "totalCell negative" : "totalCell"}>{formatCell(annual(row.values))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {infoOpen ? (
        <div className="modalScrim historyScrim" onClick={() => setInfoOpen(false)}>
          <div className="rollingInfoModal" onClick={(event) => event.stopPropagation()}>
            <header>
              <span>滚动预测说明</span>
              <button type="button" className="modalClose settingsClose" onClick={() => setInfoOpen(false)}>
                关闭
              </button>
            </header>
            <p>先选已决算成果，再选定稿预算。生成时，已决算月份直接使用实际结果，不再按预算分摊。</p>
            <p>后续月份使用“定稿全年预算 - 已决算累计”得到剩余全年目标，再按定稿预算里剩余月份的原始分布权重重新分配。</p>
            <p>生成后的表仍是 12 个月横向结构，后续可以继续接入手工调整和正式 Excel 模板导出。</p>
          </div>
        </div>
      ) : null}

      <HistoryModal open={historyOpen} kind="stage2" onClose={() => setHistoryOpen(false)} onLoadFiles={handleActualHistory} />
      <BudgetHistoryModal
        open={budgetHistoryOpen}
        title="定稿预算历史"
        eyebrow="选择一版全年预算作为滚动预测目标"
        emptyText="暂时没有定稿预算。请先进入预算模块，点击“定稿预算”。"
        versions={budgetVersions}
        selectLabel="加载预算"
        onClose={() => setBudgetHistoryOpen(false)}
        onSelect={selectFinalBudget}
      />
      <WorkbenchAppearanceSettings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        font={font}
        onThemeChange={setTheme}
        onFontChange={setFont}
      />
    </WorkbenchFrame>
  );
}
