"use client";

import { ChangeEvent, DragEvent, useEffect, useMemo, useState } from "react";
import { ArrowIcon } from "../_components/arrow-icon";
import { BudgetHistoryModal } from "../_components/budget-history-modal";
import { HomeIcon } from "../_components/home-icon";
import { WorkbenchAppearanceSettings, useWorkbenchAppearance } from "../_components/workbench-appearance";
import { WorkbenchFrame } from "../_components/workbench-frame";
import {
  BudgetHistorySnapshot,
  appendBudgetFinalSnapshot,
  hasBudgetHistory,
  readBudgetHistorySnapshots,
  writeBudgetDraftSnapshot
} from "../_lib/budget-history";
import { middleEllipsis } from "../_lib/text";
import { useTransitionRouter } from "../_lib/view-transitions";

type FileKey = "paopao" | "it168" | "itpub" | "payroll";

type BudgetDetail = {
  id: string;
  department: string;
  customer: string;
  businessType: string;
  annualRevenue: number;
  monthlyRevenue: number[];
  source: string;
};

type BudgetPayload = {
  details: BudgetDetail[];
  departments: string[];
  departmentMonthlyRevenue: Record<string, number[]>;
  payrollMonthly: Record<string, number[]>;
  notes: string[];
};

type RateInputs = {
  cost1: string;
  cost2: string;
  rebate: string;
};

type BudgetDraftSnapshot = {
  id?: string;
  title?: string;
  kind?: "draft" | "final";
  savedAt: string;
  finalizedAt?: string;
  payload: BudgetPayload | null;
  rates: Record<string, RateInputs>;
  manualValues: Record<string, string>;
  manualRevenueValues: Record<string, string>;
  lastYearValues: Record<string, string>;
  summary?: {
    revenue: number;
    margin: number;
    payroll: number;
    profit: number;
  };
};

type BudgetRow = {
  key: string;
  label: string;
  values: number[];
  section: "收入" | "直接成本" | "人力成本" | "运营费用" | "利润";
  kind?: "subtotal" | "total" | "manual" | "derived";
  manualKey?: string;
};

const FILE_ACCEPT = ".xls,.xlsx";
const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);
const EMPTY_MONTHS = Array.from({ length: 12 }, () => 0);
const DEFAULT_DEPARTMENTS = ["泡泡网", "IT168", "ITPUB", "UX", "SEO流量部", "平台营销"];

const FILE_SLOTS: Array<{ key: FileKey; title: string; hint: string }> = [
  { key: "paopao", title: "泡泡网发布额", hint: "拖入泡泡网 2026 发布额预测表" },
  { key: "it168", title: "IT168发布额", hint: "拖入 IT168 发布额预测表" },
  { key: "itpub", title: "ITPUB发布额", hint: "拖入 ITPUB 预算表" },
  { key: "payroll", title: "人力成本预测", hint: "拖入滚动预测人力成本表" }
];

const DIRECT_MANUAL_ROWS = [
  { key: "directDataFee", label: "推广费/数据费" },
  { key: "directLabor", label: "劳务费" },
  { key: "directEntertainment", label: "交际费" },
  { key: "directActivity", label: "活动费" }
];

const PAYROLL_ROWS = ["工资", "社保", "绩效奖金", "税前其他", "提成", "年度奖金", "笔记本补贴", "裁撤成本"];

const EXPENSE_ROWS = [
  { key: "training", label: "培训费" },
  { key: "specialActivity", label: "专项活动费" },
  { key: "promotion", label: "推广费" },
  { key: "travel", label: "差旅费" },
  { key: "entertainment", label: "交际费" },
  { key: "activity", label: "活动费" },
  { key: "communication", label: "通讯费" },
  { key: "transport", label: "交通费" },
  { key: "vehicle", label: "车辆费用" },
  { key: "meeting", label: "会议费" },
  { key: "rent", label: "房租及杂费" },
  { key: "office", label: "办公费用" },
  { key: "repair", label: "资产维修费" },
  { key: "professional", label: "专业服务费" },
  { key: "depreciation", label: "累计折旧" },
  { key: "amortization", label: "无形资产摊销" },
  { key: "idc", label: "IDC费用" },
  { key: "badDebt", label: "坏账准备" },
  { key: "other", label: "其他" }
];

function zeroes() {
  return [...EMPTY_MONTHS];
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
  return values.reduce((total, value) => total + value, 0);
}

function toWan(values: number[] | undefined) {
  return MONTHS.map((_, index) => ((values?.[index] ?? 0) as number) / 10000);
}

function annualYuanToWan(value: number) {
  return value / 10000;
}

function parseAmountWan(raw: string | undefined) {
  const normalized = String(raw ?? "").replace(/,/g, "").trim();
  if (!normalized) return 0;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : 0;
}

function parseRate(raw: string | undefined) {
  const normalized = String(raw ?? "").replace("%", "").trim();
  if (!normalized) return 0;
  const value = Number(normalized);
  return Number.isFinite(value) ? value / 100 : 0;
}

function normalizeRateInput(raw: string) {
  const normalized = raw.replace("%", "").trim();
  if (!normalized) return "";
  const value = Number(normalized);
  if (!Number.isFinite(value)) return raw;
  return `${value.toLocaleString("zh-CN", { maximumFractionDigits: 2, minimumFractionDigits: 0 })}%`;
}

function fmtWan(value: number) {
  if (Math.abs(value) < 0.0005) return "";
  return value.toLocaleString("zh-CN", { maximumFractionDigits: 2, minimumFractionDigits: 0 });
}

function fmtPct(value: number) {
  if (!Number.isFinite(value)) return "";
  return `${(value * 100).toFixed(1)}%`;
}

function manualMonthly(values: Record<string, string>, key: string) {
  const monthly = parseAmountWan(values[key]) / 12;
  return MONTHS.map(() => monthly);
}

function manualRevenueKey(department: string, month: number) {
  return `revenue:${department}:${month}`;
}

function hasRevenue(values: number[]) {
  return values.some((value) => Math.abs(value) > 0.0005);
}

function hasAnyValue(values: Record<string, string>) {
  return Object.values(values).some((value) => String(value ?? "").trim());
}

function ratesHaveAnyValue(rates: Record<string, RateInputs>) {
  return Object.values(rates).some((rate) => Boolean(rate.cost1.trim() || rate.cost2.trim() || rate.rebate.trim()));
}

function departmentToneClass(department: string) {
  const index = DEFAULT_DEPARTMENTS.indexOf(department);
  return `deptTone${index >= 0 ? index : 0}`;
}

function detailCalculatedValues(detail: BudgetDetail, rate: RateInputs | undefined) {
  const revenueWan = annualYuanToWan(detail.annualRevenue);
  const cost1Wan = revenueWan * parseRate(rate?.cost1);
  const cost2Wan = revenueWan * parseRate(rate?.cost2);
  const rebateWan = revenueWan * parseRate(rate?.rebate);
  const marginWan = revenueWan - cost1Wan - cost2Wan - rebateWan;
  const marginRate = revenueWan ? marginWan / revenueWan : 0;
  return { revenueWan, cost1Wan, cost2Wan, rebateWan, marginWan, marginRate };
}

function taxYuanForDetail(detail: BudgetDetail, monthRevenue: number, rates: RateInputs | undefined) {
  const cost2 = monthRevenue * parseRate(rates?.cost2);
  const rebate = monthRevenue * parseRate(rates?.rebate);

  if (detail.department === "平台营销") return monthRevenue * 0.06;
  if (detail.department === "SEO流量部") return (monthRevenue - cost2) * 0.06;

  const base = monthRevenue - rebate - cost2 * 0.5;
  const extraMediaTax =
    (detail.department === "泡泡网" && detail.businessType === "媒体业务") ||
    (detail.department === "IT168" && detail.businessType === "媒体业务") ||
    (detail.department === "ITPUB" && detail.businessType === "传统")
      ? monthRevenue * 0.5 * 0.015
      : 0;
  return base * 0.06 + extraMediaTax;
}

export default function BudgetPage() {
  const router = useTransitionRouter();
  const { theme, setTheme, font, setFont, appearanceReady } = useWorkbenchAppearance();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [files, setFiles] = useState<Partial<Record<FileKey, File>>>({});
  const [draggingKey, setDraggingKey] = useState<FileKey | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("拖入发布额和人力成本文件后，生成预算一级表与二级成本率明细。");
  const [error, setError] = useState("");
  const [payload, setPayload] = useState<BudgetPayload | null>(null);
  const [rates, setRates] = useState<Record<string, RateInputs>>({});
  const [manualValues, setManualValues] = useState<Record<string, string>>({});
  const [manualRevenueValues, setManualRevenueValues] = useState<Record<string, string>>({});
  const [lastYearValues, setLastYearValues] = useState<Record<string, string>>({});
  const [departmentFilter, setDepartmentFilter] = useState("全部");
  const [searchText, setSearchText] = useState("");
  const [historyAvailable, setHistoryAvailable] = useState(false);
  const [budgetHistoryOpen, setBudgetHistoryOpen] = useState(false);
  const [budgetHistoryVersions, setBudgetHistoryVersions] = useState<BudgetHistorySnapshot[]>([]);

  const hasFiles = Object.values(files).some(Boolean);
  const departments = payload?.departments?.length ? payload.departments : DEFAULT_DEPARTMENTS;

  const manualRevenueMonthlyWan = useMemo(() => {
    const byDepartment: Record<string, number[]> = {};
    for (const department of departments) {
      byDepartment[department] = MONTHS.map((month) => parseAmountWan(manualRevenueValues[manualRevenueKey(department, month)]));
    }
    return byDepartment;
  }, [departments, manualRevenueValues]);

  const details = useMemo(() => {
    const manualDetails = departments
      .map((department) => {
        const monthlyWan = manualRevenueMonthlyWan[department] ?? EMPTY_MONTHS;
        if (!hasRevenue(monthlyWan)) return null;
        return {
          id: `manual-revenue-${department}`,
          department,
          customer: "手填收入",
          businessType: "待填成本率",
          annualRevenue: annual(monthlyWan) * 10000,
          monthlyRevenue: monthlyWan.map((value) => value * 10000),
          source: "一级预算手填"
        } satisfies BudgetDetail;
      })
      .filter(Boolean) as BudgetDetail[];
    return [...(payload?.details ?? []), ...manualDetails];
  }, [departments, manualRevenueMonthlyWan, payload?.details]);

  useEffect(() => {
    try {
      setHistoryAvailable(hasBudgetHistory({ includeDraft: true }));
      if (new URLSearchParams(window.location.search).get("history") === "latest") {
        loadLatestBudgetHistory();
      }
    } catch {
      setHistoryAvailable(false);
    }
  }, []);

  useEffect(() => {
    if (!payload && !ratesHaveAnyValue(rates) && !hasAnyValue(manualValues) && !hasAnyValue(manualRevenueValues) && !hasAnyValue(lastYearValues)) {
      return;
    }

    const snapshot: BudgetDraftSnapshot = {
      savedAt: new Date().toISOString(),
      payload,
      rates,
      manualValues,
      manualRevenueValues,
      lastYearValues
    };

    try {
      writeBudgetDraftSnapshot(snapshot);
      setHistoryAvailable(true);
    } catch {
      // Local storage may be unavailable in restricted browser contexts.
    }
  }, [lastYearValues, manualRevenueValues, manualValues, payload, rates]);

  const computed = useMemo(() => {
    const revenueRows: BudgetRow[] = departments.map((department) => {
      const sourceValues = toWan(payload?.departmentMonthlyRevenue?.[department]);
      const hasSource = hasRevenue(sourceValues);
      return {
        key: `revenue-${department}`,
        label: department,
        section: "收入",
        values: hasSource ? sourceValues : manualRevenueMonthlyWan[department] ?? zeroes(),
        kind: hasSource ? "derived" : "manual"
      };
    });
    const revenueTotal = sumMonths(revenueRows.map((row) => row.values));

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

    const directManualRows: BudgetRow[] = DIRECT_MANUAL_ROWS.map((row) => ({
      key: row.key,
      label: row.label,
      section: "直接成本",
      values: manualMonthly(manualValues, row.key),
      kind: "manual",
      manualKey: row.key
    }));
    const directRows: BudgetRow[] = [
      { key: "cost1", label: "成本一", section: "直接成本", values: cost1, kind: "derived" },
      { key: "cost2", label: "成本二", section: "直接成本", values: cost2, kind: "derived" },
      { key: "rebate", label: "返点", section: "直接成本", values: rebate, kind: "derived" },
      { key: "tax", label: "税金及附加", section: "直接成本", values: tax, kind: "derived" },
      ...directManualRows
    ];
    const directTotal = sumMonths(directRows.map((row) => row.values));
    const grossProfit = subtractMonths(revenueTotal, directTotal);

    const payrollRows: BudgetRow[] = PAYROLL_ROWS.map((label) => ({
      key: `payroll-${label}`,
      label,
      section: "人力成本",
      values: toWan(payload?.payrollMonthly?.[label]),
      kind: "derived"
    }));
    const payrollTotal = toWan(payload?.payrollMonthly?.["人力成本合计"]);

    const expenseRows: BudgetRow[] = EXPENSE_ROWS.map((row) => ({
      key: row.key,
      label: row.label,
      section: "运营费用",
      values: manualMonthly(manualValues, row.key),
      kind: "manual",
      manualKey: row.key
    }));
    const expenseTotal = sumMonths(expenseRows.map((row) => row.values));
    const profit = subtractMonths(subtractMonths(grossProfit, payrollTotal), expenseTotal);

    const rows: BudgetRow[] = [
      ...revenueRows,
      { key: "revenueTotal", label: "发布额合计", section: "收入", values: revenueTotal, kind: "subtotal" },
      ...directRows,
      { key: "directTotal", label: "直接成本合计", section: "直接成本", values: directTotal, kind: "subtotal" },
      { key: "grossProfit", label: "毛利", section: "利润", values: grossProfit, kind: "subtotal" },
      ...payrollRows,
      { key: "payrollTotal", label: "人力成本合计", section: "人力成本", values: payrollTotal, kind: "subtotal" },
      ...expenseRows,
      { key: "expenseTotal", label: "其他运营费用合计", section: "运营费用", values: expenseTotal, kind: "subtotal" },
      { key: "netProfit", label: "净利润", section: "利润", values: profit, kind: "total" }
    ];

    return {
      rows,
      revenueTotal,
      cost1,
      cost2,
      rebate,
      tax,
      grossProfit,
      payrollTotal,
      expenseTotal,
      profit
    };
  }, [departments, details, manualRevenueMonthlyWan, manualValues, payload, rates]);

  const lastYearGroups = useMemo(
    () => ({
      revenue: computed.rows.filter((row) => row.section === "收入" && row.key !== "revenueTotal").map((row) => row.key),
      direct: computed.rows.filter((row) => row.section === "直接成本" && row.key !== "directTotal").map((row) => row.key),
      payroll: computed.rows.filter((row) => row.section === "人力成本" && row.key !== "payrollTotal").map((row) => row.key),
      expense: computed.rows.filter((row) => row.section === "运营费用" && row.key !== "expenseTotal").map((row) => row.key)
    }),
    [computed.rows]
  );

  const filteredDetails = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    return details.filter((detail) => {
      if (departmentFilter !== "全部" && detail.department !== departmentFilter) return false;
      if (!query) return true;
      return [detail.department, detail.customer, detail.businessType, detail.source].some((item) => item.toLowerCase().includes(query));
    });
  }, [departmentFilter, details, searchText]);

  const reviewTotals = useMemo(() => {
    const revenue = annual(computed.revenueTotal);
    const margin = annual(computed.grossProfit);
    const payroll = annual(computed.payrollTotal);
    const profit = annual(computed.profit);
    return { revenue, margin, payroll, profit };
  }, [computed.grossProfit, computed.payrollTotal, computed.profit, computed.revenueTotal]);

  const canFinalizeBudget = hasRevenue(computed.revenueTotal);

  const detailTotals = useMemo(() => {
    return filteredDetails.reduce(
      (total, detail) => {
        const values = detailCalculatedValues(detail, rates[detail.id]);
        total.revenueWan += values.revenueWan;
        total.cost1Wan += values.cost1Wan;
        total.cost2Wan += values.cost2Wan;
        total.rebateWan += values.rebateWan;
        total.marginWan += values.marginWan;
        return total;
      },
      { revenueWan: 0, cost1Wan: 0, cost2Wan: 0, rebateWan: 0, marginWan: 0 }
    );
  }, [filteredDetails, rates]);

  function setFile(key: FileKey, file: File) {
    if (!/\.(xlsx|xls)$/i.test(file.name)) return;
    setFiles((prev) => ({ ...prev, [key]: file }));
    setError("");
  }

  function clearFile(key: FileKey) {
    setFiles((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function onDrop(key: FileKey, event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDraggingKey(null);
    const file = event.dataTransfer.files?.[0];
    if (file) setFile(key, file);
  }

  function onPick(key: FileKey, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) setFile(key, file);
    event.currentTarget.value = "";
  }

  function updateRate(id: string, field: keyof RateInputs, value: string) {
    setRates((prev) => ({
      ...prev,
      [id]: {
        cost1: prev[id]?.cost1 ?? "",
        cost2: prev[id]?.cost2 ?? "",
        rebate: prev[id]?.rebate ?? "",
        [field]: value
      }
    }));
  }

  function normalizeRate(id: string, field: keyof RateInputs) {
    setRates((prev) => {
      const current = prev[id];
      if (!current) return prev;
      return {
        ...prev,
        [id]: {
          ...current,
          [field]: normalizeRateInput(current[field])
        }
      };
    });
  }

  function updateManualValue(key: string, value: string) {
    setManualValues((prev) => ({ ...prev, [key]: value }));
  }

  function updateManualRevenue(department: string, month: number, value: string) {
    setManualRevenueValues((prev) => ({ ...prev, [manualRevenueKey(department, month)]: value }));
  }

  function updateLastYearValue(key: string, value: string) {
    setLastYearValues((prev) => ({ ...prev, [key]: value }));
  }

  function lastYearInputValue(key: string) {
    return parseAmountWan(lastYearValues[key]);
  }

  function sumLastYear(keys: string[]) {
    return keys.reduce((total, key) => total + lastYearInputValue(key), 0);
  }

  function lastYearForRow(row: BudgetRow) {
    if (row.key === "revenueTotal") return sumLastYear(lastYearGroups.revenue);
    if (row.key === "directTotal") return sumLastYear(lastYearGroups.direct);
    if (row.key === "grossProfit") return sumLastYear(lastYearGroups.revenue) - sumLastYear(lastYearGroups.direct);
    if (row.key === "payrollTotal") return sumLastYear(lastYearGroups.payroll);
    if (row.key === "expenseTotal") return sumLastYear(lastYearGroups.expense);
    if (row.key === "netProfit") {
      return sumLastYear(lastYearGroups.revenue) - sumLastYear(lastYearGroups.direct) - sumLastYear(lastYearGroups.payroll) - sumLastYear(lastYearGroups.expense);
    }
    return lastYearInputValue(row.key);
  }

  function rowAllowsLastYearInput(row: BudgetRow) {
    return row.kind !== "subtotal" && row.kind !== "total";
  }

  function applyBudgetSnapshot(snapshot: BudgetHistorySnapshot, sourceText: string) {
    setPayload((snapshot.payload as BudgetPayload | null | undefined) ?? null);
    setRates((snapshot.rates as Record<string, RateInputs> | undefined) ?? {});
    setManualValues((snapshot.manualValues as Record<string, string> | undefined) ?? {});
    setManualRevenueValues((snapshot.manualRevenueValues as Record<string, string> | undefined) ?? {});
    setLastYearValues((snapshot.lastYearValues as Record<string, string> | undefined) ?? {});
    setError("");
    setHistoryAvailable(true);
    const savedAt = snapshot.finalizedAt ?? snapshot.savedAt;
    const savedAtText = savedAt ? new Date(savedAt).toLocaleString("zh-CN", { hour12: false }) : "";
    setStatus(savedAtText ? `已加载${sourceText}：${savedAtText}` : `已加载${sourceText}。`);
  }

  function loadLatestBudgetHistory() {
    try {
      const snapshot = readBudgetHistorySnapshots({ includeDraft: true })[0];
      if (!snapshot) {
        setStatus("暂时没有可加载的预算历史。");
        setHistoryAvailable(false);
        return;
      }
      applyBudgetSnapshot(snapshot, snapshot.kind === "final" ? "最近定稿预算" : "最近预算草稿");
    } catch {
      setStatus("预算历史读取失败，请重新生成一次预算。");
    }
  }

  function openBudgetHistory() {
    try {
      const versions = readBudgetHistorySnapshots({ includeDraft: true });
      if (versions.length === 0) {
        setStatus("暂时没有可加载的预算历史。");
        setHistoryAvailable(false);
        return;
      }
      setBudgetHistoryVersions(versions);
      setBudgetHistoryOpen(true);
      setHistoryAvailable(true);
    } catch {
      setStatus("预算历史读取失败，请重新生成一次预算。");
    }
  }

  function selectBudgetHistory(snapshot: BudgetHistorySnapshot) {
    applyBudgetSnapshot(snapshot, snapshot.kind === "final" ? "定稿预算" : "预算草稿");
    setBudgetHistoryOpen(false);
  }

  function finalizeBudget() {
    if (!canFinalizeBudget) {
      setStatus("请先生成或填写预算后再定稿。");
      return;
    }

    const now = new Date().toISOString();
    const snapshot: BudgetDraftSnapshot = {
      id: `budget-final-${Date.now()}`,
      title: `2026预算定稿 ${new Date(now).toLocaleString("zh-CN", { hour12: false })}`,
      kind: "final",
      savedAt: now,
      finalizedAt: now,
      payload,
      rates,
      manualValues,
      manualRevenueValues,
      lastYearValues,
      summary: reviewTotals
    };

    try {
      appendBudgetFinalSnapshot(snapshot);
      writeBudgetDraftSnapshot(snapshot);
      setHistoryAvailable(true);
      setError("");
      setStatus(`预算已定稿：${new Date(now).toLocaleString("zh-CN", { hour12: false })}。滚动预测会优先读取这版预算。`);
    } catch {
      setStatus("预算定稿保存失败，请检查浏览器本地存储是否可用。");
    }
  }

  async function buildBudget() {
    if (!hasFiles) {
      setError("请先上传至少一份预算来源文件。");
      return;
    }

    setLoading(true);
    setError("");
    setStatus("正在读取预算来源文件...");

    try {
      const formData = new FormData();
      for (const slot of FILE_SLOTS) {
        const file = files[slot.key];
        if (file) formData.append(slot.key, file);
      }
      const response = await fetch("/api/budget", { method: "POST", body: formData });
      const data = (await response.json()) as { message?: string; error?: string; payload?: BudgetPayload };
      if (!response.ok || !data.payload) {
        throw new Error(data.error || "预算解析失败。");
      }
      setPayload(data.payload);
      setRates({});
      setStatus(data.message || "预算明细已生成，可在二级表填写成本率。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("预算解析未完成，请检查文件后重试。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <WorkbenchFrame
      theme={theme}
      font={font}
      lang="zh-CN"
      safeTag="预算编制 · 本地解析"
      title="2026 预算模块"
      topLeading={
        <button type="button" className="settingsBtn subtleLinkBtn homeNavBtn" onClick={() => router.push("/")}>
          <HomeIcon />
          <span>返回首页</span>
        </button>
      }
      topActions={
        <>
          <button type="button" className="settingsBtn" onClick={() => setSettingsOpen(true)} aria-label="打开设置">
            <span className="settingsIcon">⚙</span>
            <span>设置</span>
          </button>
        </>
      }
      mainClassName="budgetWorkbench"
      appearanceReady={appearanceReady}
    >
      <section className="budgetUploadPanel panel">
        <div className="budgetPanelHead">
          <div>
            <h2>来源文件</h2>
            <p>发布额导入后生成收入和二级成本率明细；人力成本表按月直接带入，年度奖金落到 12 月。</p>
          </div>
          <div className="budgetActionStack">
            <button type="button" className="homeLaunchBtn budgetRunBtn" onClick={buildBudget} disabled={loading || !hasFiles}>
              <span>{loading ? "生成中..." : "生成预算表"}</span>
              <ArrowIcon direction="right" />
            </button>
            <button type="button" className="homeHistoryBtn" onClick={openBudgetHistory} disabled={!historyAvailable}>
              加载预算历史
            </button>
            <button type="button" className="homeHistoryBtn primaryHistory" onClick={finalizeBudget} disabled={!canFinalizeBudget}>
              定稿预算
            </button>
            <button type="button" className="homeHistoryBtn budgetExportBtn" disabled title="导出结构已预留，待确认 Excel 模板后接入。">
              导出 Excel
            </button>
          </div>
        </div>

        <div className="budgetDropGrid">
          {FILE_SLOTS.map((slot) => {
            const file = files[slot.key];
            return (
              <div key={slot.key} className="dropItem budgetDropItem">
                <div className="dropHead">
                  <div className="dropTitle">{slot.title}</div>
                  <div className={`fileTag ${file ? "ready" : ""}`}>{file ? "已选择" : "未选择"}</div>
                </div>
                <label
                  className={`dropZone budgetDropZone ${draggingKey === slot.key ? "active" : ""} ${file ? "ready hasFile" : ""}`}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDraggingKey(slot.key);
                  }}
                  onDragLeave={() => setDraggingKey(null)}
                  onDrop={(event) => onDrop(slot.key, event)}
                >
                  <input type="file" accept={FILE_ACCEPT} onChange={(event) => onPick(slot.key, event)} />
                  {file ? (
                    <>
                      <button
                        type="button"
                        className="dropClearBtn"
                        aria-label={`清除${slot.title}`}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          clearFile(slot.key);
                        }}
                      >
                        清除
                      </button>
                      <span className="dropReadyMark">已放入文件</span>
                      <strong className="dropFileName" title={file.name}>
                        {middleEllipsis(file.name, 34)}
                      </strong>
                      <span className="pickBtn pickBtnCompact">更换文件</span>
                    </>
                  ) : (
                    <>
                      <span className="dropHint">{slot.hint}</span>
                      <span className="pickBtn">选择文件</span>
                    </>
                  )}
                </label>
              </div>
            );
          })}
        </div>

        <div className={`budgetStatus ${error ? "error" : ""}`}>{error || status}</div>
      </section>

      <section className="budgetKpiGrid">
        <article className="panel budgetKpi">
          <span>全年发布额</span>
          <strong>{fmtWan(annual(computed.revenueTotal)) || "0"} 万</strong>
        </article>
        <article className="panel budgetKpi">
          <span>毛利</span>
          <strong>{fmtWan(reviewTotals.margin) || "0"} 万</strong>
        </article>
        <article className="panel budgetKpi">
          <span>人力成本</span>
          <strong>{fmtWan(reviewTotals.payroll) || "0"} 万</strong>
        </article>
        <article className="panel budgetKpi">
          <span>净利润</span>
          <strong>{fmtWan(reviewTotals.profit) || "0"} 万</strong>
        </article>
      </section>

      <section className="panel budgetTablePanel">
        <div className="budgetPanelHead">
          <div>
            <h2>一级预算明细</h2>
            <p>金额单位：万元。手填项填全年金额，系统自动平摊到 12 个月。</p>
          </div>
        </div>
        <div className="budgetTableWrap">
          <table className="budgetMainTable">
            <colgroup>
              <col className="mainSubjectCol" />
              {MONTHS.map((month) => (
                <col key={month} className="mainMonthCol" />
              ))}
              <col className="mainTotalCol" />
              <col className="mainLastYearCol" />
            </colgroup>
            <thead>
              <tr>
                <th>科目</th>
                {MONTHS.map((month) => (
                  <th key={month}>{month}月</th>
                ))}
                <th>合计</th>
                <th>上年数字</th>
              </tr>
            </thead>
            <tbody>
              {computed.rows.map((row) => (
                <tr key={`${row.section}-${row.label}`} className={`budgetRow ${row.kind ?? ""} section-${row.section}`}>
                  <th>
                    <span className="budgetSubject">
                      <span>{row.label}</span>
                      <em>{row.section}</em>
                    </span>
                  </th>
                  {row.values.map((value, index) => (
                    <td key={index} className={`budgetMonthCell ${value < 0 ? "negative" : ""}`}>
                      {row.section === "收入" && row.kind === "manual" ? (
                        <input
                          value={manualRevenueValues[manualRevenueKey(row.label, index + 1)] ?? ""}
                          inputMode="decimal"
                          placeholder=""
                          aria-label={`${row.label}${index + 1}月收入`}
                          onChange={(event) => updateManualRevenue(row.label, index + 1, event.target.value)}
                        />
                      ) : (
                        fmtWan(value)
                      )}
                    </td>
                  ))}
                  <td className={`budgetTotalCell ${annual(row.values) < 0 ? "negative" : ""}`}>
                    {row.manualKey ? (
                      <input
                        value={manualValues[row.manualKey] ?? ""}
                        inputMode="decimal"
                        placeholder="全年"
                        onChange={(event) => updateManualValue(row.manualKey!, event.target.value)}
                      />
                    ) : (
                      fmtWan(annual(row.values))
                    )}
                  </td>
                  <td className={`budgetLastYearCell ${lastYearForRow(row) < 0 ? "negative" : ""}`}>
                    {rowAllowsLastYearInput(row) ? (
                      <input value={lastYearValues[row.key] ?? ""} inputMode="decimal" placeholder="上年" onChange={(event) => updateLastYearValue(row.key, event.target.value)} />
                    ) : (
                      fmtWan(lastYearForRow(row))
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel budgetDetailPanel">
        <div className="budgetPanelHead">
          <div>
            <h2>二级发布额与成本率明细</h2>
            <p>左侧由发布额文件自动生成；业务人员只填写成本一率、成本二率、返点率。</p>
          </div>
          <div className="budgetDetailTools">
            <select value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)} aria-label="筛选部门">
              <option value="全部">全部部门</option>
              {departments.map((department) => (
                <option key={department} value={department}>
                  {department}
                </option>
              ))}
            </select>
            <input value={searchText} placeholder="搜索客户/业务类型" onChange={(event) => setSearchText(event.target.value)} />
          </div>
        </div>

        <div className="budgetTableWrap">
          <table className="budgetDetailTable">
            <colgroup>
              <col className="detailDeptCol" />
              <col className="detailCustomerCol" />
              <col className="detailBizCol" />
              <col className="detailAmountCol" />
              <col className="detailRateCol" />
              <col className="detailAmountCol" />
              <col className="detailRateCol" />
              <col className="detailAmountCol" />
              <col className="detailRateCol" />
              <col className="detailAmountCol" />
              <col className="detailAmountCol" />
              <col className="detailRatioCol" />
            </colgroup>
            <thead>
              <tr>
                <th>部门</th>
                <th>客户</th>
                <th>业务类型</th>
                <th>全年收入</th>
                <th>成本一率</th>
                <th>成本一</th>
                <th>成本二率</th>
                <th>成本二</th>
                <th>返点率</th>
                <th>返点</th>
                <th>毛利</th>
                <th>毛利率</th>
              </tr>
            </thead>
            <tbody>
              {filteredDetails.length > 0 ? (
                <>
                  <tr className="budgetDetailSummaryRow">
                    <td>合计</td>
                    <td>{departmentFilter === "全部" ? "当前全部明细" : departmentFilter}</td>
                    <td>{filteredDetails.length}项</td>
                    <td>{fmtWan(detailTotals.revenueWan)}</td>
                    <td>—</td>
                    <td>{fmtWan(detailTotals.cost1Wan)}</td>
                    <td>—</td>
                    <td>{fmtWan(detailTotals.cost2Wan)}</td>
                    <td>—</td>
                    <td>{fmtWan(detailTotals.rebateWan)}</td>
                    <td className={detailTotals.marginWan < 0 ? "negative" : ""}>{fmtWan(detailTotals.marginWan)}</td>
                    <td className={detailTotals.marginWan < 0 ? "negative" : ""}>{fmtPct(detailTotals.revenueWan ? detailTotals.marginWan / detailTotals.revenueWan : 0)}</td>
                  </tr>
                  {filteredDetails.map((detail) => {
                  const rate = rates[detail.id];
                  const { revenueWan, cost1Wan, cost2Wan, rebateWan, marginWan, marginRate } = detailCalculatedValues(detail, rate);

                  return (
                    <tr key={detail.id} className={departmentToneClass(detail.department)}>
                      <td>{detail.department}</td>
                      <td className="budgetCustomerCell" title={detail.customer}>
                        {detail.customer}
                      </td>
                      <td>{detail.businessType}</td>
                      <td>{fmtWan(revenueWan)}</td>
                      <td>
                        <input
                          value={rate?.cost1 ?? ""}
                          inputMode="decimal"
                          placeholder="%"
                          onBlur={() => normalizeRate(detail.id, "cost1")}
                          onChange={(event) => updateRate(detail.id, "cost1", event.target.value)}
                        />
                      </td>
                      <td>{fmtWan(cost1Wan)}</td>
                      <td>
                        <input
                          value={rate?.cost2 ?? ""}
                          inputMode="decimal"
                          placeholder="%"
                          onBlur={() => normalizeRate(detail.id, "cost2")}
                          onChange={(event) => updateRate(detail.id, "cost2", event.target.value)}
                        />
                      </td>
                      <td>{fmtWan(cost2Wan)}</td>
                      <td>
                        <input
                          value={rate?.rebate ?? ""}
                          inputMode="decimal"
                          placeholder="%"
                          onBlur={() => normalizeRate(detail.id, "rebate")}
                          onChange={(event) => updateRate(detail.id, "rebate", event.target.value)}
                        />
                      </td>
                      <td>{fmtWan(rebateWan)}</td>
                      <td className={marginWan < 0 ? "negative" : ""}>{fmtWan(marginWan)}</td>
                      <td className={marginRate < 0 ? "negative" : ""}>{fmtPct(marginRate)}</td>
                    </tr>
                  );
                })}
                </>
              ) : (
                <tr>
                  <td colSpan={12} className="budgetEmptyCell">
                    上传发布额文件后，这里会自动列出部门、客户和业务类型。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <BudgetHistoryModal
        open={budgetHistoryOpen}
        title="预算历史"
        eyebrow="选择预算草稿或定稿版本"
        emptyText="暂时没有可加载的预算历史。"
        versions={budgetHistoryVersions}
        selectLabel="加载预算"
        onClose={() => setBudgetHistoryOpen(false)}
        onSelect={selectBudgetHistory}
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
