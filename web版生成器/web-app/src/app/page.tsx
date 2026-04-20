"use client";

import { DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";

type ResultState =
  | { type: "idle"; message: string }
  | { type: "loading"; message: string }
  | { type: "ok"; message: string }
  | { type: "error"; message: string };

type FileKey = "revenue" | "u8" | "payroll";
type FileState = Record<FileKey, string>;
type Locale = "zh" | "en";
type ThemeKey = "consult" | "mist" | "night" | "amber" | "berry";
type FontKey = "sans" | "serif" | "song" | "kai";

type ValidationRow = {
  metric: string;
  source: string;
  target: string;
  diff: string;
  status: "pass" | "warn" | "pending";
};

type ValidationSummary = {
  generatedFile?: string;
  generatedAt?: string;
  rows: ValidationRow[];
  notes: string[];
  revenuePanels?: RevenuePanel[];
  revenueTotalCheck?: RevenueTotalCheck;
  u8ControlCheck?: U8ControlCheck;
};

type ExportPayload = {
  fileName: string;
  blobUrl: string;
};

type DetailModalKind = "revenue" | "u8" | null;

type RevenuePanel = {
  name: string;
  sourcePublish: number;
  sourceCost: number;
  targetPublish: number;
  targetCost: number;
};

type RevenueTotalCheck = {
  sourcePublish: number;
  sourceCost: number;
  targetPublish: number;
  targetCost: number;
  diffPublish: number;
  diffCost: number;
  status: "pass" | "warn" | "pending";
};

type U8ControlSheetRow = {
  sheet: string;
  controlTotal: number;
  operatingPick: number;
  operatingNonPick: number;
  nonOperatingPick: number;
  nonOperatingNonPick: number;
  totalCheck: number;
  diff: number;
  status: "pass" | "warn" | "pending";
};

type U8ControlCheck = {
  sourceControlTotal: number;
  sourceMappedTotal: number;
  sourceMappedFinanceTotal: number;
  operatingPickTotal: number;
  operatingNonPickTotal: number;
  nonOperatingPickTotal: number;
  nonOperatingNonPickTotal: number;
  bucketTotal: number;
  targetWrittenTotal: number;
  diffControlVsMapped: number;
  diffMappedVsTarget: number;
  diffControlVsTarget: number;
  status: "pass" | "warn" | "pending";
  sheetRows: U8ControlSheetRow[];
};

const COPY = {
  zh: {
    title: "管理报表生成引擎",
    safeTag: "本地处理，不上传云端",
    poweredBy: "POWERED BY JIAZENG",
    leftTitle: "上传文件",
    ymTitle: "管理报表月份",
    year: "年份",
    month: "月份",
    rightTitle: "校验与摘要",
    rightDesc: "",
    runButton: "解析文件",
    running: "正在解析，请稍候...",
    idleStatus: "请先上传文件并点击生成，系统会根据已上传文件自动执行可用的校验。",
    okPrefix: "生成成功：",
    fail: "生成失败，请检查输入文件。",
    pick: "选择文件",
    dropHint: "拖拽 Excel 到此处，或点击选择",
    tips: "保持终端窗口开启，修改代码后只需刷新浏览器即可预览变化。",
    revenueTitle: "收入与成本对账",
    u8Title: "U8运营费用核对",
    laborTitle: "人工成本对账（下阶段）",
    controlTotal: "原始底部控制总额",
    u8OperatingPick: "运营体+取数科目",
    u8OperatingNonPick: "运营体+非取数科目",
    u8NonOperatingPick: "非运营体+取数科目",
    u8NonOperatingNonPick: "非运营体+非取数科目",
    u8BucketTotal: "四项合计",
    u8ExpenseTotal: "费用合计",
    u8TotalCheck: "总核对",
    mappedTotal: "映射分类汇总总额",
    targetTotal: "模板写入总额",
    controlTargetDiff: "控制-写入差额",
    detailToggle: "展开 9 家公司明细",
    company: "公司",
    statusTitle: "执行状态：",
    filesReady: "文件已就绪",
    notSelected: "未选择文件",
    exportBtn: "导出 Excel",
    exportDisabled: "未生成",
    metric: "指标",
    source: "源数据",
    target: "生成结果",
    diff: "差额",
    state: "状态",
    pass: "通过",
    warn: "警告",
    pending: "待接入",
    publishAmount: "总收入",
    totalCost: "总成本",
    sourceData: "源数据",
    totalCheckCol: "总额核对",
    revenueTotalPass: "总额核对一致",
    revenueTotalWarn: "总额核对不一致",
    u8TotalPass: "总费用核对一致",
    u8TotalWarn: "总费用核对不一致",
    totalIncome: "收入合计",
    totalCostLabel: "成本合计",
    bizPublishTotal: "业务发布额合计",
    detailLink: "详情",
    modalClose: "关闭",
    detailTitleRevenue: "收入与成本总额核对详情",
    detailTitleU8: "U8运营费用核对详情",
    detailSourceTotal: "源侧合计",
    detailTargetTotal: "生成侧合计",
    detailDifference: "差额",
    wrongTypePrefix: "文件类型疑似不匹配：",
    wrongTypeHint: "请改用对应类型文件。",
    settings: "设置",
    settingsClose: "关闭",
    settingsLang: "语言",
    settingsTheme: "配色方案",
    settingsFont: "字体",
    settingsFontHint: "仅作用于当前工作台界面",
    themeMist: "雾岭青",
    themeNight: "夜幕黑",
    themeConsult: "咨询蓝",
    themeAmber: "秋金橙",
    themeBerry: "莓果粉",
    fontSans: "思源黑体",
    fontSerif: "思源宋体",
    fontSong: "宋体",
    fontKai: "楷体",
    languageZh: "中文",
    languageEn: "English",
    settingsOpen: "设置工作台"
  },
  en: {
    title: "Management Reporting Engine",
    safeTag: "Local only, never uploads to cloud",
    poweredBy: "POWERED BY JIAZENG",
    leftTitle: "Files",
    ymTitle: "Reporting Period",
    year: "Year",
    month: "Month",
    rightTitle: "Checks & Summary",
    rightDesc: "",
    runButton: "Parse Files",
    running: "Parsing files...",
    idleStatus: "Upload files and start parsing. The system will run all available checks automatically.",
    okPrefix: "Generated: ",
    fail: "Generation failed. Please check the input files.",
    pick: "Choose File",
    dropHint: "Drop Excel here or click to choose",
    tips: "Keep the terminal window open. Refresh the browser after code changes to preview updates.",
    revenueTitle: "Revenue & Cost Check",
    u8Title: "U8 Expense Check",
    laborTitle: "Payroll Cost Check (Next)",
    controlTotal: "Bottom Control Total",
    u8OperatingPick: "Operating + Picked",
    u8OperatingNonPick: "Operating + Non-picked",
    u8NonOperatingPick: "Non-operating + Picked",
    u8NonOperatingNonPick: "Non-operating + Non-picked",
    u8BucketTotal: "Four Buckets",
    u8ExpenseTotal: "Expense Total",
    u8TotalCheck: "Overall Check",
    mappedTotal: "Mapped Total",
    targetTotal: "Written Total",
    controlTargetDiff: "Control vs Written",
    detailToggle: "Show 9 company details",
    company: "Company",
    statusTitle: "Status:",
    filesReady: "files ready",
    notSelected: "No file",
    exportBtn: "Export Excel",
    exportDisabled: "Not ready",
    metric: "Metric",
    source: "Source",
    target: "Output",
    diff: "Difference",
    state: "State",
    pass: "Pass",
    warn: "Warn",
    pending: "Pending",
    publishAmount: "Revenue",
    totalCost: "Cost",
    sourceData: "Source",
    totalCheckCol: "Total Check",
    revenueTotalPass: "Total check matched",
    revenueTotalWarn: "Total check mismatch",
    u8TotalPass: "Expense check matched",
    u8TotalWarn: "Expense check mismatch",
    totalIncome: "Revenue Total",
    totalCostLabel: "Cost Total",
    bizPublishTotal: "Business Totals",
    detailLink: "Details",
    modalClose: "Close",
    detailTitleRevenue: "Revenue & Cost Detail",
    detailTitleU8: "U8 Expense Detail",
    detailSourceTotal: "Source Total",
    detailTargetTotal: "Output Total",
    detailDifference: "Difference",
    wrongTypePrefix: "Possible file mismatch: ",
    wrongTypeHint: "Please choose the correct file type.",
    settings: "Settings",
    settingsClose: "Close",
    settingsLang: "Language",
    settingsTheme: "Theme",
    settingsFont: "Typeface",
    settingsFontHint: "Applies to the workbench UI only",
    themeMist: "Mist Green",
    themeNight: "Midnight",
    themeConsult: "Consult Blue",
    themeAmber: "Amber",
    themeBerry: "Berry",
    fontSans: "Source Han Sans",
    fontSerif: "Source Han Serif",
    fontSong: "Songti",
    fontKai: "Kaiti",
    languageZh: "中文",
    languageEn: "English",
    settingsOpen: "Workbench settings"
  }
} as const;

const FILE_SPECS: Array<{ key: FileKey; mustInclude: string[] }> = [
  { key: "revenue", mustInclude: ["发布额", "成本明细"] },
  { key: "u8", mustInclude: ["u8", "运营费用"] },
  { key: "payroll", mustInclude: ["法人表", "扣个税"] }
];

const THEME_OPTIONS: Array<{ key: ThemeKey; dot: string; labelKey: keyof (typeof COPY)["zh"] }> = [
  { key: "mist", dot: "#12805f", labelKey: "themeMist" },
  { key: "night", dot: "#1f2937", labelKey: "themeNight" },
  { key: "consult", dot: "#2f61b7", labelKey: "themeConsult" },
  { key: "amber", dot: "#c36a16", labelKey: "themeAmber" },
  { key: "berry", dot: "#c13c8f", labelKey: "themeBerry" }
];

const FONT_OPTIONS: Array<{ key: FontKey; labelKey: keyof (typeof COPY)["zh"] }> = [
  { key: "sans", labelKey: "fontSans" },
  { key: "serif", labelKey: "fontSerif" },
  { key: "kai", labelKey: "fontKai" }
];

const YEAR_OPTIONS = Array.from({ length: 11 }, (_, index) => String(2020 + index));
const MONTH_OPTIONS = Array.from({ length: 12 }, (_, index) => String(index + 1));

function isExcel(file: File) {
  const lower = file.name.toLowerCase();
  return lower.endsWith(".xls") || lower.endsWith(".xlsx");
}

function isExpectedFileName(key: FileKey, fileName: string): boolean {
  const lower = fileName.toLowerCase();
  const slot = FILE_SPECS.find((item) => item.key === key);
  if (!slot) return true;
  return slot.mustInclude.every((kw) => lower.includes(kw.toLowerCase()));
}

function monthInFileName(fileName: string, month: string): boolean {
  const m = String(Number(month));
  if (!m || m === "0") return false;
  return fileName.includes(`${m}\u6708`);
}

function middleEllipsis(text: string, maxLength = 30): string {
  if (!text || text.length <= maxLength) return text;
  const keep = Math.max(4, Math.floor((maxLength - 1) / 2));
  return `${text.slice(0, keep)}...${text.slice(text.length - keep)}`;
}

export default function Page() {
  const now = useMemo(() => new Date(), []);
  const defaultYear = String(Math.min(2030, Math.max(2020, now.getFullYear())));
  const [locale, setLocale] = useState<Locale>("zh");
  const [theme, setTheme] = useState<ThemeKey>("consult");
  const [font, setFont] = useState<FontKey>("sans");
  const [year, setYear] = useState(defaultYear);
  const [month, setMonth] = useState("3");
  const [dragging, setDragging] = useState<FileKey | null>(null);
  const [files, setFiles] = useState<FileState>({ revenue: "", u8: "", payroll: "" });
  const [status, setStatus] = useState<ResultState>({ type: "idle", message: COPY.zh.idleStatus });
  const [summary, setSummary] = useState<ValidationSummary>({ rows: [], notes: [] });
  const [exportPayload, setExportPayload] = useState<ExportPayload | null>(null);
  const [detailModal, setDetailModal] = useState<DetailModalKind>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const inputRefs = useRef<Record<FileKey, HTMLInputElement | null>>({ revenue: null, u8: null, payroll: null });
  const TEXT = COPY[locale];
  const FILE_SLOTS: Array<{ key: FileKey; label: string; mustInclude: string[] }> = useMemo(
    () => [
      { key: "revenue", label: locale === "zh" ? "发布额成本明细" : "Revenue Detail", mustInclude: FILE_SPECS[0].mustInclude },
      { key: "u8", label: locale === "zh" ? "U8 运营费用" : "U8 Expense", mustInclude: FILE_SPECS[1].mustInclude },
      { key: "payroll", label: locale === "zh" ? "法人表（扣个税版）" : "Payroll Sheet", mustInclude: FILE_SPECS[2].mustInclude }
    ],
    [locale]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedLocale = window.localStorage.getItem("st-report-locale") as Locale | null;
    const savedTheme = window.localStorage.getItem("st-report-theme") as ThemeKey | null;
    const savedFont = window.localStorage.getItem("st-report-font") as FontKey | null;
    if (savedLocale === "zh" || savedLocale === "en") setLocale(savedLocale);
    if (savedTheme && THEME_OPTIONS.some((item) => item.key === savedTheme)) setTheme(savedTheme);
    if (savedFont && FONT_OPTIONS.some((item) => item.key === savedFont)) setFont(savedFont);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem("st-report-locale", locale);
    window.localStorage.setItem("st-report-theme", theme);
    window.localStorage.setItem("st-report-font", font);
  }, [locale, theme, font]);

  useEffect(() => {
    return () => {
      if (exportPayload?.blobUrl) {
        URL.revokeObjectURL(exportPayload.blobUrl);
      }
    };
  }, [exportPayload]);

  function setFileToInput(key: FileKey, file: File) {
    if (!isExcel(file)) {
      setStatus({ type: "error", message: locale === "zh" ? "只支持 .xls 或 .xlsx 文件。" : "Only .xls or .xlsx files are supported." });
      return;
    }

    if (!isExpectedFileName(key, file.name)) {
      const slot = FILE_SLOTS.find((item) => item.key === key);
      setStatus({
        type: "error",
        message: `${TEXT.wrongTypePrefix}${slot?.label ?? key} - ${file.name}。${TEXT.wrongTypeHint}`
      });
      return;
    }

    const input = inputRefs.current[key];
    if (!input) return;
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;

    setFiles((prev) => ({ ...prev, [key]: file.name }));
    setStatus({ type: "idle", message: TEXT.idleStatus });
  }

  function onDrop(key: FileKey, e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(null);
    const file = e.dataTransfer.files?.[0];
    if (file) setFileToInput(key, file);
  }

  function validateBeforeSubmit() {
    const revenueFile = inputRefs.current.revenue?.files?.[0];
    const u8File = inputRefs.current.u8?.files?.[0];
    const payrollFile = inputRefs.current.payroll?.files?.[0];

    if (!revenueFile && !u8File && !payrollFile) {
      return locale === "zh" ? "请至少上传 1 个 Excel 文件。" : "Please upload at least one Excel file.";
    }
    if (revenueFile && !isExpectedFileName("revenue", revenueFile.name)) {
      return `${TEXT.wrongTypePrefix}${FILE_SLOTS.find((item) => item.key === "revenue")?.label ?? "revenue"} - ${revenueFile.name}。${TEXT.wrongTypeHint}`;
    }

    if (u8File) {
      if (!isExpectedFileName("u8", u8File.name)) {
        return `${TEXT.wrongTypePrefix}${FILE_SLOTS.find((item) => item.key === "u8")?.label ?? "u8"} - ${u8File.name}。${TEXT.wrongTypeHint}`;
      }
      if (!monthInFileName(u8File.name, month)) {
        return locale === "zh"
          ? `U8运营费用文件月份与当前参数不一致：当前月份=${month}。`
          : `The U8 expense file month does not match the current month: ${month}.`;
      }
    }
    if (payrollFile) {
      if (!isExpectedFileName("payroll", payrollFile.name)) {
        return `${TEXT.wrongTypePrefix}${FILE_SLOTS.find((item) => item.key === "payroll")?.label ?? "payroll"} - ${payrollFile.name}。${TEXT.wrongTypeHint}`;
      }
      if (!monthInFileName(payrollFile.name, month)) {
        return locale === "zh"
          ? `法人表文件月份与当前参数不一致：当前月份=${month}。`
          : `The payroll file month does not match the current month: ${month}.`;
      }
    }
    return "";
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const validateMessage = validateBeforeSubmit();
    if (validateMessage) {
      setStatus({ type: "error", message: validateMessage });
      return;
    }

    if (exportPayload?.blobUrl) {
      URL.revokeObjectURL(exportPayload.blobUrl);
      setExportPayload(null);
    }

    const formData = new FormData(e.currentTarget);
    setStatus({ type: "loading", message: TEXT.running });

    const hasRevenue = Boolean(inputRefs.current.revenue?.files?.[0]);
    const hasU8 = Boolean(inputRefs.current.u8?.files?.[0]);
    const hasPayroll = Boolean(inputRefs.current.payroll?.files?.[0]);
    const fullMode = hasRevenue && hasU8 && hasPayroll;

    if (!fullMode) {
      const merged: ValidationSummary = { rows: [], notes: [] };
      const messageParts: string[] = [];

      if (hasRevenue) {
        const revenueRes = await fetch("/api/revenue-preview", { method: "POST", body: formData });
        if (!revenueRes.ok) {
          const payload = (await revenueRes.json().catch(() => null)) as { error?: string } | null;
          setStatus({ type: "error", message: payload?.error ?? TEXT.fail });
          setSummary({ rows: [], notes: [] });
          return;
        }
        const payload = (await revenueRes.json()) as { summary?: ValidationSummary; message?: string };
        if (payload.summary?.revenuePanels) merged.revenuePanels = payload.summary.revenuePanels;
        if (payload.summary?.revenueTotalCheck) merged.revenueTotalCheck = payload.summary.revenueTotalCheck;
        if (Array.isArray(payload.summary?.notes)) merged.notes.push(...(payload.summary?.notes ?? []));
        messageParts.push(payload.message ?? (locale === "zh" ? "收入成本预校成功" : "Revenue checks completed"));
      }

      if (hasU8) {
        const u8Res = await fetch("/api/u8-preview", { method: "POST", body: formData });
        if (!u8Res.ok) {
          const payload = (await u8Res.json().catch(() => null)) as { error?: string } | null;
          setStatus({ type: "error", message: payload?.error ?? TEXT.fail });
          setSummary({ rows: [], notes: [] });
          return;
        }
        const payload = (await u8Res.json()) as { summary?: ValidationSummary; message?: string };
        if (payload.summary?.u8ControlCheck) merged.u8ControlCheck = payload.summary.u8ControlCheck;
        if (Array.isArray(payload.summary?.notes)) merged.notes.push(...(payload.summary?.notes ?? []));
        messageParts.push(payload.message ?? (locale === "zh" ? "U8费用预校成功" : "U8 checks completed"));
      }

      if (hasPayroll) {
        const payrollRes = await fetch("/api/payroll-preview", { method: "POST", body: formData });
        if (!payrollRes.ok) {
          const payload = (await payrollRes.json().catch(() => null)) as { error?: string } | null;
          setStatus({ type: "error", message: payload?.error ?? TEXT.fail });
          setSummary({ rows: [], notes: [] });
          return;
        }
        const payload = (await payrollRes.json()) as { summary?: ValidationSummary; message?: string };
        if (Array.isArray(payload.summary?.rows)) merged.rows = [...merged.rows, ...(payload.summary?.rows ?? [])];
        if (Array.isArray(payload.summary?.notes)) merged.notes.push(...(payload.summary?.notes ?? []));
        messageParts.push(payload.message ?? (locale === "zh" ? "法人表预校成功" : "Payroll checks completed"));
      }

      setSummary(merged);
      setStatus({ type: "ok", message: messageParts.join("；") || TEXT.idleStatus });
      return;
    }

    const response = await fetch("/api/dept-monthly", { method: "POST", body: formData });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      setStatus({ type: "error", message: payload?.error ?? TEXT.fail });
      setSummary({ rows: [], notes: [] });
      return;
    }

    const summaryHeader = response.headers.get("X-Validation-Summary");
    if (!summaryHeader) {
      setSummary({ rows: [], notes: [] });
    } else {
      try {
        setSummary(JSON.parse(decodeURIComponent(summaryHeader)) as ValidationSummary);
      } catch {
        setSummary({ rows: [], notes: [] });
      }
    }

    const blob = await response.blob();
    const fileName =
      response.headers.get("X-Output-Filename") ??
      `${year}\u5e74${String(month).padStart(2, "0")}\u6708\u90e8\u95e8\u51b3\u7b97.xlsx`;
    const blobUrl = URL.createObjectURL(blob);
    setExportPayload({ fileName, blobUrl });

    setStatus({ type: "ok", message: `${TEXT.okPrefix}${fileName}` });
  }

  async function exportResultFile() {
    if (exportPayload) {
      const a = document.createElement("a");
      a.href = exportPayload.blobUrl;
      a.download = exportPayload.fileName;
      a.click();
      return;
    }

    if (!canExport) return;
    setStatus({
      type: "loading",
      message: locale === "zh" ? "正在导出部门明细 Excel，请稍候..." : "Exporting the Excel workbook..."
    });

    const formData = new FormData();
    formData.append("year", year);
    formData.append("month", month);
    const revenueFile = inputRefs.current.revenue?.files?.[0];
    const u8File = inputRefs.current.u8?.files?.[0];
    const payrollFile = inputRefs.current.payroll?.files?.[0];
    if (revenueFile) formData.append("revenue", revenueFile);
    if (u8File) formData.append("u8", u8File);
    if (payrollFile) formData.append("payroll", payrollFile);

    const response = await fetch("/api/dept-export", { method: "POST", body: formData });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      setStatus({ type: "error", message: payload?.error ?? TEXT.fail });
      return;
    }

    const blob = await response.blob();
    const encodedName = response.headers.get("X-Output-Filename");
    let fileName = `${year}年${String(month).padStart(2, "0")}月部门决算.xlsx`;
    if (encodedName) {
      try {
        fileName = decodeURIComponent(encodedName);
      } catch {
        fileName = encodedName;
      }
    }
    const blobUrl = URL.createObjectURL(blob);
    setExportPayload({ fileName, blobUrl });

    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = fileName;
    a.click();
    setStatus({ type: "ok", message: `${TEXT.okPrefix}${fileName}` });
  }

  const completeCount = FILE_SLOTS.filter((slot) => files[slot.key]).length;
  const payrollRows = summary.rows.filter((item) => item.metric.startsWith("\u6cd5\u4eba\u8868"));
  const tableRows =
    payrollRows.length > 0
      ? payrollRows
      : [
          { metric: locale === "zh" ? "法人表-提成" : "Payroll-Commission", source: TEXT.pending, target: TEXT.pending, diff: TEXT.pending, status: "pending" as const },
          { metric: locale === "zh" ? "法人表-工资" : "Payroll-Wages", source: TEXT.pending, target: TEXT.pending, diff: TEXT.pending, status: "pending" as const },
          { metric: locale === "zh" ? "法人表-裁撤成本" : "Payroll-Layoff", source: TEXT.pending, target: TEXT.pending, diff: TEXT.pending, status: "pending" as const },
          { metric: locale === "zh" ? "法人表-社保" : "Payroll-Social Insurance", source: TEXT.pending, target: TEXT.pending, diff: TEXT.pending, status: "pending" as const },
          { metric: locale === "zh" ? "法人表-奖惩基金" : "Payroll-Rewards", source: TEXT.pending, target: TEXT.pending, diff: TEXT.pending, status: "pending" as const }
        ];

  const defaultRevenuePanels: RevenuePanel[] = [
    { name: locale === "zh" ? "泡泡网" : "Pcpop", sourcePublish: NaN, sourceCost: NaN, targetPublish: NaN, targetCost: NaN },
    { name: "IT168", sourcePublish: NaN, sourceCost: NaN, targetPublish: NaN, targetCost: NaN },
    { name: "UX", sourcePublish: NaN, sourceCost: NaN, targetPublish: NaN, targetCost: NaN },
    { name: "ITPUB", sourcePublish: NaN, sourceCost: NaN, targetPublish: NaN, targetCost: NaN }
  ];
  const revenuePanels = summary.revenuePanels && summary.revenuePanels.length === 4 ? summary.revenuePanels : defaultRevenuePanels;
  const revenueTotal: RevenueTotalCheck =
    summary.revenueTotalCheck ??
    ({
      sourcePublish: NaN,
      sourceCost: NaN,
      targetPublish: NaN,
      targetCost: NaN,
      diffPublish: NaN,
      diffCost: NaN,
      status: "pending"
    } as RevenueTotalCheck);
  const defaultU8ControlCheck: U8ControlCheck = {
    sourceControlTotal: NaN,
    sourceMappedTotal: NaN,
    sourceMappedFinanceTotal: NaN,
    operatingPickTotal: NaN,
    operatingNonPickTotal: NaN,
    nonOperatingPickTotal: NaN,
    nonOperatingNonPickTotal: NaN,
    bucketTotal: NaN,
    targetWrittenTotal: NaN,
    diffControlVsMapped: NaN,
    diffMappedVsTarget: NaN,
    diffControlVsTarget: NaN,
    status: "pending",
    sheetRows: []
  };
  const u8Control = summary.u8ControlCheck ?? defaultU8ControlCheck;
  const hasRevenuePreview = revenuePanels.some(
    (item) => Number.isFinite(item.sourcePublish) || Number.isFinite(item.sourceCost)
  );
  const hasU8Preview =
    Number.isFinite(u8Control.sourceControlTotal) ||
    Number.isFinite(u8Control.bucketTotal) ||
    u8Control.sheetRows.length > 0;
  const hasLaborPreview = tableRows.some((row) => row.status !== "pending");
  const payrollStatus: "pass" | "warn" | "pending" =
    tableRows.some((row) => row.status === "warn")
      ? "warn"
      : tableRows.some((row) => row.status === "pass")
        ? "pass"
        : "pending";
  const canExport = Boolean(exportPayload) || hasRevenuePreview || hasU8Preview || hasLaborPreview;
  const revenueCardPublishTotal = revenuePanels.reduce(
    (sum, item) => sum + (Number.isFinite(item.sourcePublish) ? item.sourcePublish : 0),
    0
  );
  const revenueCardCostTotal = revenuePanels.reduce(
    (sum, item) => sum + (Number.isFinite(item.sourceCost) ? item.sourceCost : 0),
    0
  );

  function fmtCell(value: string) {
    const num = Number(value);
    if (Number.isFinite(num)) {
      return num.toLocaleString(locale === "zh" ? "zh-CN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return value;
  }

  function fmtNum(value: number) {
    if (!Number.isFinite(value)) return TEXT.pending;
    return value.toLocaleString(locale === "zh" ? "zh-CN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function statusHeadline(kind: "revenue" | "u8", statusValue: "pass" | "warn" | "pending") {
    if (kind === "revenue") {
      if (statusValue === "pass") return `${TEXT.revenueTotalPass} ✅`;
      if (statusValue === "warn") return `${TEXT.revenueTotalWarn} ❌`;
      return TEXT.totalCheckCol;
    }
    if (statusValue === "pass") return `${TEXT.u8TotalPass} ✅`;
    if (statusValue === "warn") return `${TEXT.u8TotalWarn} ❌`;
    return TEXT.u8TotalCheck;
  }

  function payrollHeadline(statusValue: "pass" | "warn" | "pending") {
    if (statusValue === "pass") return locale === "zh" ? "人工成本核对一致 ✅" : "Payroll checks passed ✅";
    if (statusValue === "warn") return locale === "zh" ? "人工成本核对不一致 ❌" : "Payroll checks failed ❌";
    return locale === "zh" ? "人工成本总核对" : "Payroll Total Check";
  }

  function companyStatusMark(statusValue: "pass" | "warn" | "pending") {
    if (statusValue === "pass") return "✅";
    if (statusValue === "warn") return "❌";
    return "";
  }

  return (
    <main className={`app appShell theme-${theme} font-${font}`} lang={locale}>
      <header className="topCard">
        <div className="topMeta">
          <div className="safeTag">{TEXT.safeTag}</div>
          <button type="button" className="settingsBtn" onClick={() => setSettingsOpen(true)} aria-label={TEXT.settingsOpen}>
            <span className="settingsIcon">⚙</span>
            <span>{TEXT.settings}</span>
          </button>
        </div>
        <h1>{TEXT.title}</h1>
        <div className="topSignature">{TEXT.poweredBy}</div>
      </header>

      <form className="workArea" onSubmit={onSubmit}>
        <section className="leftPane">
          <div className="panel">
            <div className="panelHead">
              <h2>{TEXT.leftTitle}</h2>
              <div className="counter">
                {completeCount}/3 <span>{TEXT.filesReady}</span>
              </div>
            </div>

            <div className="ymRow">
              <h3>{TEXT.ymTitle}</h3>
              <div className="ymInline">
                <label>
                  <span>{TEXT.year}</span>
                  <select name="year" value={year} onChange={(e) => setYear(e.target.value)} required>
                    {YEAR_OPTIONS.map((optionYear) => (
                      <option key={optionYear} value={optionYear}>
                        {optionYear}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>{TEXT.month}</span>
                  <select name="month" value={month} onChange={(e) => setMonth(e.target.value)} required>
                    {MONTH_OPTIONS.map((optionMonth) => (
                      <option key={optionMonth} value={optionMonth}>
                        {optionMonth}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="dropList">
              {FILE_SLOTS.map((slot) => (
                <div key={slot.key} className="dropItem">
                    <div className="dropHead">
                      <div className="dropTitle" title={slot.label}>{slot.label}</div>
                      <div className={`fileTag ${files[slot.key] ? "ready" : ""}`} title={files[slot.key] || TEXT.notSelected}>
                        {files[slot.key] ? middleEllipsis(files[slot.key]) : TEXT.notSelected}
                      </div>
                    </div>
                  <label
                    className={`dropZone ${dragging === slot.key ? "active" : ""} ${files[slot.key] ? "ready" : ""}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(slot.key);
                    }}
                    onDragLeave={() => setDragging(null)}
                    onDrop={(e) => onDrop(slot.key, e)}
                  >
                    <input
                      ref={(node) => {
                        inputRefs.current[slot.key] = node;
                      }}
                      name={slot.key}
                      type="file"
                      accept=".xls,.xlsx"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) setFileToInput(slot.key, file);
                      }}
                    />
                    <span className="dropHint">{TEXT.dropHint}</span>
                    <span className="pickBtn">{TEXT.pick}</span>
                  </label>
                </div>
              ))}
            </div>

            <div className="runRow">
              <button type="submit" disabled={status.type === "loading"}>
                {status.type === "loading" ? TEXT.running : TEXT.runButton}
              </button>
            </div>
          </div>
        </section>

        <section className="rightPane">
          <div className="panel resultPanel">
            <div className="resultHead">
              <div>
                <h2>{TEXT.rightTitle}</h2>
                {TEXT.rightDesc ? <p className="panelDesc">{TEXT.rightDesc}</p> : null}
              </div>
              <div className="resultActions">
                <button
                  type="button"
                  className="exportBtn"
                  onClick={() => {
                    void exportResultFile();
                  }}
                  disabled={!canExport}
                  title={!canExport ? TEXT.exportDisabled : TEXT.exportBtn}
                >
                  {TEXT.exportBtn}
                </button>
              </div>
            </div>

            <div className={`statusLine ${status.type}`}>
              <strong>{TEXT.statusTitle}</strong>
              <span>{status.message}</span>
            </div>

            <div className="checkTableWrap">
              <div className="revenueWrap">
                <div className="u8CheckHead">
                  <h3>{TEXT.revenueTitle}</h3>
                  <div className="headlineActions">
                    <span className={`checkHeadline ${revenueTotal.status}`}>{statusHeadline("revenue", revenueTotal.status)}</span>
                    <button type="button" className="detailTrigger" onClick={() => setDetailModal("revenue")}>
                      {TEXT.detailLink}
                    </button>
                  </div>
                </div>
                <div className="revenueGrid">
                  {revenuePanels.map((item) => (
                    <article key={item.name} className="bizCard">
                      <h4>{item.name}</h4>
                      <div className="bizRow inline">
                        <span>{TEXT.publishAmount}</span>
                        <strong>{fmtNum(item.sourcePublish)}</strong>
                      </div>
                      <div className="bizRow inline">
                        <span>{TEXT.totalCost}</span>
                        <strong>{fmtNum(item.sourceCost)}</strong>
                      </div>
                    </article>
                  ))}

                  <article className={`bizCard totalCard ${revenueTotal.status}`}>
                    <div className="totalCardHead">
                      <h4>{TEXT.bizPublishTotal}</h4>
                    </div>
                    <div className="bizGroup compact">
                      <div className="bizRow inline">
                        <span>{TEXT.totalIncome}</span>
                        <strong>{fmtNum(revenueCardPublishTotal)}</strong>
                      </div>
                      <div className="bizRow inline">
                        <span>{TEXT.totalCostLabel}</span>
                        <strong>{fmtNum(revenueCardCostTotal)}</strong>
                      </div>
                    </div>
                  </article>
                </div>
              </div>

              <div className={`u8CheckWrap ${u8Control.status}`}>
                <div className="u8CheckHead">
                  <h3>{TEXT.u8Title}</h3>
                  <div className="headlineActions">
                    <span className={`checkHeadline ${u8Control.status}`}>{statusHeadline("u8", u8Control.status)}</span>
                    <button type="button" className="detailTrigger" onClick={() => setDetailModal("u8")}>
                      {TEXT.detailLink}
                    </button>
                  </div>
                </div>
                <div className="u8FiveGrid">
                  <article className="bizCard">
                    <h4>{TEXT.u8OperatingPick}</h4>
                    <div className="bizRow inline">
                      <span>{TEXT.sourceData}</span>
                      <strong>{fmtNum(u8Control.operatingPickTotal)}</strong>
                    </div>
                  </article>
                  <article className="bizCard">
                    <h4>{TEXT.u8OperatingNonPick}</h4>
                    <div className="bizRow inline">
                      <span>{TEXT.sourceData}</span>
                      <strong>{fmtNum(u8Control.operatingNonPickTotal)}</strong>
                    </div>
                  </article>
                  <article className="bizCard">
                    <h4>{TEXT.u8NonOperatingPick}</h4>
                    <div className="bizRow inline">
                      <span>{TEXT.sourceData}</span>
                      <strong>{fmtNum(u8Control.nonOperatingPickTotal)}</strong>
                    </div>
                  </article>
                  <article className="bizCard">
                    <h4>{TEXT.u8NonOperatingNonPick}</h4>
                    <div className="bizRow inline">
                      <span>{TEXT.sourceData}</span>
                      <strong>{fmtNum(u8Control.nonOperatingNonPickTotal)}</strong>
                    </div>
                  </article>
                  <article className={`bizCard totalCard ${u8Control.status}`}>
                    <div className="totalCardHead compactHead">
                      <h4>{TEXT.u8ExpenseTotal}</h4>
                    </div>
                    <div className="bizRow inline totalInline">
                      <span>{TEXT.u8ExpenseTotal}</span>
                      <strong>{fmtNum(u8Control.bucketTotal)}</strong>
                    </div>
                  </article>
                </div>
                <details className="u8DetailBox">
                  <summary>{TEXT.detailToggle}</summary>
                  <table className="checkTable compactTable">
                    <thead>
                      <tr>
                        <th>{TEXT.company}</th>
                        <th>{TEXT.u8OperatingPick}</th>
                        <th>{TEXT.u8OperatingNonPick}</th>
                        <th>{TEXT.u8NonOperatingPick}</th>
                        <th>{TEXT.u8NonOperatingNonPick}</th>
                        <th>{TEXT.u8BucketTotal}</th>
                        <th>{TEXT.controlTotal}</th>
                        <th>{TEXT.diff}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {u8Control.sheetRows.length > 0 ? (
                        u8Control.sheetRows.map((item) => (
                          <tr key={item.sheet}>
                            <td>
                              <span className="companyCell">
                                <span>{item.sheet}</span>
                                {companyStatusMark(item.status) ? (
                                  <span className={`companyMark ${item.status}`}>{companyStatusMark(item.status)}</span>
                                ) : null}
                              </span>
                            </td>
                            <td className="num">{fmtNum(item.operatingPick)}</td>
                            <td className="num">{fmtNum(item.operatingNonPick)}</td>
                            <td className="num">{fmtNum(item.nonOperatingPick)}</td>
                            <td className="num">{fmtNum(item.nonOperatingNonPick)}</td>
                            <td className="num">{fmtNum(item.totalCheck)}</td>
                            <td className="num">{fmtNum(item.controlTotal)}</td>
                            <td className="num">{fmtNum(item.diff)}</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td>{TEXT.pending}</td>
                          <td className="num">{TEXT.pending}</td>
                          <td className="num">{TEXT.pending}</td>
                          <td className="num">{TEXT.pending}</td>
                          <td className="num">{TEXT.pending}</td>
                          <td className="num">{TEXT.pending}</td>
                          <td className="num">{TEXT.pending}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </details>
              </div>

              <div className="u8CheckHead">
                <h3>{TEXT.laborTitle}</h3>
                <div className="headlineActions">
                  <span className={`checkHeadline ${payrollStatus}`}>{payrollHeadline(payrollStatus)}</span>
                </div>
              </div>

              <table className="checkTable">
                <thead>
                  <tr>
                    <th>{TEXT.metric}</th>
                    <th>{TEXT.source}</th>
                    <th>{TEXT.target}</th>
                    <th>{TEXT.diff}</th>
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((row) => (
                    <tr key={row.metric}>
                      <td>{row.metric}</td>
                      <td className="num">{fmtCell(row.source)}</td>
                      <td className="num">{fmtCell(row.target)}</td>
                      <td className="num">{fmtCell(row.diff)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

            </div>

          </div>
        </section>
      </form>

      {detailModal ? (
        <div className="modalScrim" onClick={() => setDetailModal(null)}>
          <div className="detailModal" onClick={(e) => e.stopPropagation()}>
            <div className="detailModalHead">
              <div>
                <h3>{detailModal === "revenue" ? TEXT.detailTitleRevenue : TEXT.detailTitleU8}</h3>
                <p>
                  {detailModal === "revenue"
                    ? statusHeadline("revenue", revenueTotal.status)
                    : statusHeadline("u8", u8Control.status)}
                </p>
              </div>
              <button type="button" className="modalClose" onClick={() => setDetailModal(null)}>
                {TEXT.modalClose}
              </button>
            </div>

            {detailModal === "revenue" ? (
              <div className="detailModalBody">
                <div className="detailTableWrap">
                  <table className="checkTable detailTable">
                    <thead>
                      <tr>
                        <th>{TEXT.company}</th>
                        <th>{TEXT.detailSourceTotal}</th>
                        <th>{TEXT.detailTargetTotal}</th>
                        <th>{TEXT.detailDifference}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {revenuePanels.map((item) => (
                        <tr key={`${item.name}-publish`}>
                          <td>{`${item.name}-${TEXT.publishAmount}`}</td>
                          <td className="num">{fmtNum(item.sourcePublish)}</td>
                          <td className="num">{fmtNum(item.targetPublish)}</td>
                          <td className="num">{fmtNum(item.targetPublish - item.sourcePublish)}</td>
                        </tr>
                      ))}
                      <tr className="detailSummaryRow">
                        <td>{TEXT.totalIncome}</td>
                        <td className="num">{fmtNum(revenueTotal.sourcePublish)}</td>
                        <td className="num">{fmtNum(revenueTotal.targetPublish)}</td>
                        <td className="num">{fmtNum(revenueTotal.diffPublish)}</td>
                      </tr>
                      {revenuePanels.map((item) => (
                        <tr key={`${item.name}-cost`}>
                          <td>{`${item.name}-${TEXT.totalCost}`}</td>
                          <td className="num">{fmtNum(item.sourceCost)}</td>
                          <td className="num">{fmtNum(item.targetCost)}</td>
                          <td className="num">{fmtNum(item.targetCost - item.sourceCost)}</td>
                        </tr>
                      ))}
                      <tr className="detailSummaryRow">
                        <td>{TEXT.totalCostLabel}</td>
                        <td className="num">{fmtNum(revenueTotal.sourceCost)}</td>
                        <td className="num">{fmtNum(revenueTotal.targetCost)}</td>
                        <td className="num">{fmtNum(revenueTotal.diffCost)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="detailModalBody">
                <div className="detailKeyGrid">
                  <article className="detailKeyCard">
                    <span>{TEXT.controlTotal}</span>
                    <strong>{fmtNum(u8Control.sourceControlTotal)}</strong>
                  </article>
                  <article className="detailKeyCard">
                    <span>{TEXT.mappedTotal}</span>
                    <strong>{fmtNum(u8Control.sourceMappedTotal)}</strong>
                  </article>
                  <article className="detailKeyCard">
                    <span>{TEXT.targetTotal}</span>
                    <strong>{fmtNum(u8Control.targetWrittenTotal)}</strong>
                  </article>
                  <article className="detailKeyCard">
                    <span>{TEXT.u8BucketTotal}</span>
                    <strong>{fmtNum(u8Control.bucketTotal)}</strong>
                  </article>
                </div>
                <div className="detailTableWrap">
                  <table className="checkTable detailTable">
                    <thead>
                      <tr>
                        <th>{TEXT.metric}</th>
                        <th>{TEXT.detailSourceTotal}</th>
                        <th>{TEXT.detailTargetTotal}</th>
                        <th>{TEXT.detailDifference}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>{TEXT.u8OperatingPick}</td>
                        <td className="num">{fmtNum(u8Control.operatingPickTotal)}</td>
                        <td className="num">{TEXT.pending}</td>
                        <td className="num">{TEXT.pending}</td>
                      </tr>
                      <tr>
                        <td>{TEXT.u8OperatingNonPick}</td>
                        <td className="num">{fmtNum(u8Control.operatingNonPickTotal)}</td>
                        <td className="num">{TEXT.pending}</td>
                        <td className="num">{TEXT.pending}</td>
                      </tr>
                      <tr>
                        <td>{TEXT.u8NonOperatingPick}</td>
                        <td className="num">{fmtNum(u8Control.nonOperatingPickTotal)}</td>
                        <td className="num">{TEXT.pending}</td>
                        <td className="num">{TEXT.pending}</td>
                      </tr>
                      <tr>
                        <td>{TEXT.u8NonOperatingNonPick}</td>
                        <td className="num">{fmtNum(u8Control.nonOperatingNonPickTotal)}</td>
                        <td className="num">{TEXT.pending}</td>
                        <td className="num">{TEXT.pending}</td>
                      </tr>
                      <tr className="detailSummaryRow">
                        <td>{TEXT.u8BucketTotal}</td>
                        <td className="num">{fmtNum(u8Control.bucketTotal)}</td>
                        <td className="num">{fmtNum(u8Control.sourceControlTotal)}</td>
                        <td className="num">{fmtNum(u8Control.diffControlVsMapped)}</td>
                      </tr>
                      <tr className="detailSummaryRow">
                        <td>{TEXT.controlTargetDiff}</td>
                        <td className="num">{fmtNum(u8Control.sourceControlTotal)}</td>
                        <td className="num">{fmtNum(u8Control.targetWrittenTotal)}</td>
                        <td className="num">{fmtNum(u8Control.diffControlVsTarget)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {settingsOpen ? (
        <div className="modalScrim settingsScrim" onClick={() => setSettingsOpen(false)}>
          <div className="settingsModal" onClick={(e) => e.stopPropagation()}>
            <div className="settingsHeader">
              <h3>{TEXT.settings}</h3>
              <button type="button" className="modalClose settingsClose" onClick={() => setSettingsOpen(false)}>
                {TEXT.settingsClose}
              </button>
            </div>

            <div className="settingsSection">
              <div className="settingsLabel">{TEXT.settingsLang}</div>
              <div className="settingsControls settingsControlsLang">
                <button
                  type="button"
                  className={`settingsChoice settingsChoiceLang ${locale === "zh" ? "selected" : ""}`}
                  onClick={() => setLocale("zh")}
                >
                  {COPY.zh.languageZh}
                </button>
                <button
                  type="button"
                  className={`settingsChoice settingsChoiceLang ${locale === "en" ? "selected" : ""}`}
                  onClick={() => setLocale("en")}
                >
                  {COPY.en.languageEn}
                </button>
              </div>
            </div>

            <div className="settingsSection">
              <div className="settingsLabel">{TEXT.settingsTheme}</div>
              <div className="settingsControls settingsControlsTheme">
                {THEME_OPTIONS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className={`settingsChoice settingsChoiceTheme ${theme === option.key ? "selected" : ""}`}
                    onClick={() => setTheme(option.key)}
                  >
                    <span className="themeDot" style={{ backgroundColor: option.dot }} />
                    <span>{TEXT[option.labelKey]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="settingsSection">
              <div className="settingsLabel">{TEXT.settingsFont}</div>
              <div className="settingsControls settingsControlsFont">
                {FONT_OPTIONS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className={`settingsChoice settingsChoiceFont ${font === option.key ? "selected" : ""}`}
                    onClick={() => setFont(option.key)}
                  >
                    {TEXT[option.labelKey]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
