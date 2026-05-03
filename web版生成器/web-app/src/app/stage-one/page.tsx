"use client";

import { DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { WorkbenchPreferencesSettings, useWorkbenchPreferences } from "../_components/workbench-preferences";
import { WorkbenchFrame } from "../_components/workbench-frame";
import { ArrowIcon } from "../_components/arrow-icon";
import { HistoryModal } from "../_components/history-modal";
import { HomeIcon } from "../_components/home-icon";
import {
  createDownloadPayloadAndCacheFromBase64,
  createDownloadPayloadAndCacheFromResponse,
  createDownloadPayloadFromCache,
  downloadPayload,
  parseJsonHeader,
  revokeDownloadPayload
} from "../_lib/download-payload";
import { HistoryRecord } from "../_lib/history-client";
import { STAGE_ONE_FILE_SPECS } from "../_lib/file-rules";
import { consumeStageOneDraft, stageOneDraftSignature, stashStageOneDraft } from "../_lib/staged-files";
import { VIEW_TRANSITION_BRIDGE_DELAY, useTransitionRouter } from "../_lib/view-transitions";
import { Locale, STAGE_ONE_COPY, STAGE_ONE_MONTH_OPTIONS, STAGE_ONE_YEAR_OPTIONS } from "./content";
import { StageOneDetailModal } from "./detail-modal";
import { StageOneResultPanel } from "./result-panel";
import {
  DetailModalKind,
  ExportPayload,
  FileKey,
  FileState,
  ResultState,
  ValidationSummary
} from "./types";
import { StageOneUploadPanel } from "./upload-panel";
import {
  hasMissingStageOneSummaryBlock,
  mergeStageOneSummaryBlocks,
  missingStageOneSummaryBlocks
} from "./summary-blocks";
import type { StageOneSummaryRequirements } from "./summary-blocks";
import {
  buildPayrollRows,
  companyStatusMark as getCompanyStatusMark,
  formatCellValue,
  formatHeadcountNumber,
  formatSummaryNumber,
  getPayrollHeadcount,
  getRevenuePanels,
  getRevenueTotal,
  getU8Control,
  hasLaborPreview,
  hasRevenuePreview,
  hasU8Preview,
  isExcel,
  isExpectedFileName,
  monthInFileName,
  normalizeValidationSummary,
  payrollStatus as getPayrollStatus,
  payrollHeadline as getPayrollHeadline,
  revenueCardTotals,
  statusHeadline as getStatusHeadline
} from "./utils";

const LOCALE_OPTIONS: Array<{ value: Locale; labelKey: keyof (typeof STAGE_ONE_COPY)["zh"] }> = [
  { value: "zh", labelKey: "languageZh" },
  { value: "en", labelKey: "languageEn" }
];
const LOCALE_VALUES = ["zh", "en"] as const;
const FILE_KEYS: FileKey[] = ["revenue", "u8", "payroll"];

export default function Page() {
  const router = useTransitionRouter();
  const now = useMemo(() => new Date(), []);
  const defaultYear = String(Math.min(2030, Math.max(2020, now.getFullYear())));
  const { locale, setLocale, theme, setTheme, font, setFont, appearanceReady } = useWorkbenchPreferences({
    defaultLocale: "zh",
    localeOptions: LOCALE_VALUES
  });
  const [year, setYear] = useState(defaultYear);
  const [month, setMonth] = useState("3");
  const [dragging, setDragging] = useState<FileKey | null>(null);
  const [files, setFiles] = useState<FileState>({ revenue: "", u8: "", payroll: "" });
  const [status, setStatus] = useState<ResultState>({ type: "idle", message: STAGE_ONE_COPY.zh.idleStatus });
  const [summary, setSummary] = useState<ValidationSummary>({ rows: [], notes: [] });
  const [exportPayload, setExportPayload] = useState<ExportPayload | null>(null);
  const [detailModal, setDetailModal] = useState<DetailModalKind>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leavingHome, setLeavingHome] = useState(false);
  const [leavingPostProcess, setLeavingPostProcess] = useState(false);

  const inputRefs = useRef<Record<FileKey, HTMLInputElement | null>>({ revenue: null, u8: null, payroll: null });
  const formRef = useRef<HTMLFormElement | null>(null);
  const TEXT = STAGE_ONE_COPY[locale];
  const parsingLabel = locale === "zh" ? "解析中" : "Parsing";
  const FILE_SLOTS: Array<{ key: FileKey; label: string; matchAny: string[] }> = useMemo(
    () => [
      {
        key: "revenue",
        label: locale === "zh" ? "发布额成本明细" : "Revenue Detail",
        matchAny: STAGE_ONE_FILE_SPECS[0].matchAny
      },
      { key: "u8", label: locale === "zh" ? "U8 运营费用" : "U8 Expense", matchAny: STAGE_ONE_FILE_SPECS[1].matchAny },
      {
        key: "payroll",
        label: locale === "zh" ? "法人表（扣个税版）" : "Payroll Sheet",
        matchAny: STAGE_ONE_FILE_SPECS[2].matchAny
      }
    ],
    [locale]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const routeYear = params.get("year");
    const routeMonth = params.get("month");
    const autoRun = params.get("autoRun") === "1";
    const bridge = params.get("bridge");
    const nextYear = params.get("nextYear");
    const nextMonth = params.get("nextMonth");
    const nextAutoRun = params.get("nextAutoRun") === "1";
    if (routeYear && STAGE_ONE_YEAR_OPTIONS.includes(routeYear)) setYear(routeYear);
    if (routeMonth && STAGE_ONE_MONTH_OPTIONS.includes(String(Number(routeMonth)))) setMonth(String(Number(routeMonth)));

    if (bridge === "to-stage2" && nextYear && nextMonth) {
      window.setTimeout(() => {
        const autoRunParam = nextAutoRun ? "&autoRun=1" : "";
        router.push(`/dept-by-month?year=${encodeURIComponent(nextYear)}&month=${encodeURIComponent(nextMonth)}${autoRunParam}`);
      }, VIEW_TRANSITION_BRIDGE_DELAY);
      return;
    }

    const draft = consumeStageOneDraft();
    if (!draft) return;

    if (STAGE_ONE_YEAR_OPTIONS.includes(draft.year)) setYear(draft.year);
    if (STAGE_ONE_MONTH_OPTIONS.includes(String(Number(draft.month)))) setMonth(String(Number(draft.month)));

    let hasDraftFile = false;
    for (const [key, file] of Object.entries(draft.files) as Array<[FileKey, File | undefined]>) {
      if (file) {
        hasDraftFile = true;
        setFileToInput(key, file);
      }
    }
    stashStageOneDraft({ year: draft.year, month: draft.month, files: draft.files, parsed: draft.parsed });
    const draftSignature = stageOneDraftSignature({ year: draft.year, month: draft.month, files: draft.files });
    const parsed = draft.parsed?.signature === draftSignature ? draft.parsed : undefined;
    let restoredStatusType: ResultState["type"] = "ok";
    if (parsed?.summary) {
      const restoredSummary = normalizeValidationSummary(parsed.summary);
      const restoredRequirements = {
        revenue: Boolean(draft.files.revenue),
        u8: Boolean(draft.files.u8),
        payroll: Boolean(draft.files.payroll)
      };
      restoredStatusType = hasMissingStageOneSummaryBlock(missingStageOneSummaryBlocks(restoredSummary, restoredRequirements)) ? "warn" : "ok";
      setSummary(restoredSummary);
    } else if (parsed?.output) {
      restoredStatusType = "warn";
    }
    if (parsed?.output) setExportPayload(createDownloadPayloadFromCache(parsed.output));
    if (parsed?.statusMessage || parsed?.output) {
      const restoredMessage = parsed.statusMessage ?? `${TEXT.okPrefix}${parsed.output?.fileName ?? "历史结果"}`;
      setStatus({
        type: restoredStatusType,
        message:
          restoredStatusType === "warn" && !restoredMessage.includes(TEXT.summaryMissing)
            ? `${restoredMessage}；${TEXT.summaryMissing}`
            : restoredMessage
      });
    }

    if (autoRun && hasDraftFile && !parsed) {
      window.setTimeout(() => {
        formRef.current?.requestSubmit();
      }, 80);
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeDownloadPayload(exportPayload);
    };
  }, [exportPayload]);

  useEffect(() => {
    const draftFiles = collectDraftFiles();
    if (Object.keys(draftFiles).length === 0) return;
    stashStageOneDraft({ year, month, files: draftFiles });
  }, [files, month, year]);

  function collectDraftFiles(overrides: Partial<Record<FileKey, File>> = {}) {
    const draftFiles: Partial<Record<FileKey, File>> = {};
    for (const key of FILE_KEYS) {
      const file = overrides[key] ?? inputRefs.current[key]?.files?.[0];
      if (file) draftFiles[key] = file;
    }
    return draftFiles;
  }

  function persistStageOneDraft(overrides: Partial<Record<FileKey, File>> = {}) {
    const draftFiles = collectDraftFiles(overrides);
    if (Object.keys(draftFiles).length === 0) return;
    stashStageOneDraft({ year, month, files: draftFiles });
  }

  function resetDerivedResult(nextMessage: string = TEXT.idleStatus) {
    revokeDownloadPayload(exportPayload);
    setExportPayload(null);
    setSummary({ rows: [], notes: [] });
    setStatus({ type: "idle", message: nextMessage });
  }

  function updateYear(nextYear: string) {
    setYear(nextYear);
    resetDerivedResult();
  }

  function updateMonth(nextMonth: string) {
    setMonth(nextMonth);
    resetDerivedResult();
  }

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
    persistStageOneDraft({ [key]: file });
    resetDerivedResult();
  }

  function clearFile(key: FileKey) {
    const input = inputRefs.current[key];
    if (input) input.value = "";

    const nextFiles: Partial<Record<FileKey, File>> = {};
    for (const item of FILE_KEYS) {
      if (item === key) continue;
      const file = inputRefs.current[item]?.files?.[0];
      if (file) nextFiles[item] = file;
    }

    setFiles((prev) => ({ ...prev, [key]: "" }));
    stashStageOneDraft({ year, month, files: nextFiles });
    resetDerivedResult(locale === "zh" ? "已清除文件，可重新拖入或选择。" : "File cleared. Drop or choose another file.");
  }

  function applyHistoryRecord(record: HistoryRecord, loadedFiles: Record<string, File>) {
    const nextYear = String(record.year);
    const nextMonth = String(record.month ?? month);
    const nextFiles: Partial<Record<FileKey, File>> = {};
    const nextFileNames: FileState = { revenue: "", u8: "", payroll: "" };

    for (const key of FILE_KEYS) {
      const file = loadedFiles[key];
      if (!file || !isExcel(file) || !isExpectedFileName(key, file.name)) continue;
      if ((key === "u8" || key === "payroll") && !monthInFileName(file.name, nextMonth)) continue;

      const input = inputRefs.current[key];
      if (input) {
        const dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
      }
      nextFiles[key] = file;
      nextFileNames[key] = file.name;
    }

    setYear(nextYear);
    setMonth(nextMonth);
    setFiles(nextFileNames);
    stashStageOneDraft({ year: nextYear, month: nextMonth, files: nextFiles });
    resetDerivedResult(`已加载历史记录：${record.title}。`);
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

  async function buildMissingSummary(formData: FormData, missing: StageOneSummaryRequirements): Promise<ValidationSummary> {
    const merged: ValidationSummary = { rows: [], notes: [] };

    if (missing.revenue) {
      const response = await fetch("/api/revenue-preview", { method: "POST", body: formData });
      if (response.ok) {
        const payload = (await response.json().catch(() => null)) as { summary?: ValidationSummary } | null;
        if (payload?.summary?.revenuePanels) merged.revenuePanels = payload.summary.revenuePanels;
        if (payload?.summary?.revenueTotalCheck) merged.revenueTotalCheck = payload.summary.revenueTotalCheck;
        if (Array.isArray(payload?.summary?.notes)) merged.notes.push(...payload.summary.notes);
      }
    }

    if (missing.u8) {
      const response = await fetch("/api/u8-preview", { method: "POST", body: formData });
      if (response.ok) {
        const payload = (await response.json().catch(() => null)) as { summary?: ValidationSummary } | null;
        if (payload?.summary?.u8ControlCheck) merged.u8ControlCheck = payload.summary.u8ControlCheck;
        if (Array.isArray(payload?.summary?.notes)) merged.notes.push(...payload.summary.notes);
      }
    }

    if (missing.payroll) {
      const response = await fetch("/api/payroll-preview", { method: "POST", body: formData });
      if (response.ok) {
        const payload = (await response.json().catch(() => null)) as { summary?: ValidationSummary } | null;
        if (Array.isArray(payload?.summary?.rows)) merged.rows = [...merged.rows, ...payload.summary.rows];
        if (payload?.summary?.payrollHeadcount) merged.payrollHeadcount = payload.summary.payrollHeadcount;
        if (Array.isArray(payload?.summary?.notes)) merged.notes.push(...payload.summary.notes);
      }
    }

    return normalizeValidationSummary(merged);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const validateMessage = validateBeforeSubmit();
    if (validateMessage) {
      setStatus({ type: "error", message: validateMessage });
      return;
    }

    if (exportPayload) {
      revokeDownloadPayload(exportPayload);
      setExportPayload(null);
    }

    const formData = new FormData(e.currentTarget);
    setSummary({ rows: [], notes: [] });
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

      const normalizedMerged = normalizeValidationSummary(merged);
      const partialRequirements = { revenue: hasRevenue, u8: hasU8, payroll: hasPayroll };
      const partialMissingBlocks = missingStageOneSummaryBlocks(normalizedMerged, partialRequirements);
      const partialSummaryMissing = hasMissingStageOneSummaryBlock(partialMissingBlocks);
      setSummary(normalizedMerged);
      setStatus({
        type: partialSummaryMissing ? "warn" : "ok",
        message: partialSummaryMissing ? `${messageParts.join("；") || TEXT.idleStatus}；${TEXT.summaryMissing}` : messageParts.join("；") || TEXT.idleStatus
      });
      return;
    }

    formData.append("responseMode", "json");
    const response = await fetch("/api/dept-monthly", { method: "POST", body: formData });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      setStatus({ type: "error", message: payload?.error ?? TEXT.fail });
      setSummary({ rows: [], notes: [] });
      return;
    }

    const result = (await response.json()) as {
      fileName?: string;
      workbookBase64?: string;
      summary?: ValidationSummary;
    };
    if (!result.fileName || !result.workbookBase64) {
      setStatus({ type: "error", message: TEXT.fail });
      setSummary({ rows: [], notes: [] });
      return;
    }

    const requirements = { revenue: hasRevenue, u8: hasU8, payroll: hasPayroll };
    let parsedSummary = normalizeValidationSummary(result.summary ?? null);
    let missingBlocks = missingStageOneSummaryBlocks(parsedSummary, requirements);
    if (hasMissingStageOneSummaryBlock(missingBlocks)) {
      const fallbackSummary = await buildMissingSummary(formData, missingBlocks);
      parsedSummary = mergeStageOneSummaryBlocks(parsedSummary, fallbackSummary);
      missingBlocks = missingStageOneSummaryBlocks(parsedSummary, requirements);
    }
    const summaryMissing = hasMissingStageOneSummaryBlock(missingBlocks);
    setSummary(parsedSummary);
    const { payload, cached } = createDownloadPayloadAndCacheFromBase64(result.workbookBase64, result.fileName);
    setExportPayload(payload);

    const parsedFiles = collectDraftFiles();
    const statusMessage = summaryMissing ? `${TEXT.okPrefix}${payload.fileName}；${TEXT.summaryMissing}` : `${TEXT.okPrefix}${payload.fileName}`;
    stashStageOneDraft({
      year,
      month,
      files: parsedFiles,
      parsed: {
        signature: stageOneDraftSignature({ year, month, files: parsedFiles }),
        parsedAt: new Date().toISOString(),
        statusMessage,
        summary: parsedSummary,
        output: cached
      }
    });

    setStatus({ type: summaryMissing ? "warn" : "ok", message: statusMessage });
  }

  async function exportResultFile() {
    if (exportPayload) {
      downloadPayload(exportPayload);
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

    const parsedSummary = parseJsonHeader<ValidationSummary>(response, "X-Validation-Summary");
    const normalizedExportSummary = parsedSummary ? normalizeValidationSummary(parsedSummary) : null;
    const exportRequirements = { revenue: Boolean(revenueFile), u8: Boolean(u8File), payroll: Boolean(payrollFile) };
    let exportSummary = normalizedExportSummary ?? summary;
    let exportMissingBlocks = missingStageOneSummaryBlocks(exportSummary, exportRequirements);
    if (hasMissingStageOneSummaryBlock(exportMissingBlocks)) {
      const fallbackSummary = await buildMissingSummary(formData, exportMissingBlocks);
      exportSummary = mergeStageOneSummaryBlocks(exportSummary, fallbackSummary);
      exportMissingBlocks = missingStageOneSummaryBlocks(exportSummary, exportRequirements);
    }
    setSummary(exportSummary);

    const { payload, cached } = await createDownloadPayloadAndCacheFromResponse(
      response,
      `${year}年${String(month).padStart(2, "0")}月部门决算.xlsx`
    );
    setExportPayload(payload);
    downloadPayload(payload);

    const summaryMissing = hasMissingStageOneSummaryBlock(exportMissingBlocks);
    const statusMessage = summaryMissing ? `${TEXT.okPrefix}${payload.fileName}；${TEXT.summaryMissing}` : `${TEXT.okPrefix}${payload.fileName}`;
    if (parsedSummary || !summaryMissing) {
      const parsedFiles = collectDraftFiles();
      stashStageOneDraft({
        year,
        month,
        files: parsedFiles,
        parsed: {
          signature: stageOneDraftSignature({ year, month, files: parsedFiles }),
          parsedAt: new Date().toISOString(),
          statusMessage,
          summary: exportSummary,
          output: cached
        }
      });
    }

    setStatus({ type: summaryMissing ? "warn" : "ok", message: statusMessage });
  }

  const completeCount = FILE_SLOTS.filter((slot) => files[slot.key]).length;
  const tableRows = buildPayrollRows(summary, TEXT, locale);
  const revenuePanels = getRevenuePanels(summary, locale);
  const revenueTotal = getRevenueTotal(summary);
  const u8Control = getU8Control(summary);
  const payrollHeadcount = getPayrollHeadcount(summary);
  const payrollStatus = getPayrollStatus(tableRows);
  const canExport = Boolean(exportPayload) || hasRevenuePreview(revenuePanels) || hasU8Preview(u8Control) || hasLaborPreview(tableRows);
  const { publishTotal: revenueCardPublishTotal, costTotal: revenueCardCostTotal } = revenueCardTotals(revenuePanels);

  const fmtCell = (value: string) => formatCellValue(value, locale);
  const fmtNum = (value: number) => formatSummaryNumber(value, TEXT, locale);
  const fmtHeadcount = (value: number) => formatHeadcountNumber(value, TEXT, locale);
  const statusHeadline = (kind: "revenue" | "u8", statusValue: "pass" | "warn" | "pending") => getStatusHeadline(kind, statusValue, TEXT);
  const payrollHeadline = (statusValue: "pass" | "warn" | "pending") => getPayrollHeadline(statusValue, locale);
  const companyStatusMark = (statusValue: "pass" | "warn" | "pending") => getCompanyStatusMark(statusValue);

  function backToWorkbench() {
    if (leavingHome) return;
    setLeavingHome(true);
    persistStageOneDraft();
    router.push("/");
  }

  function goToPostProcess() {
    if (leavingPostProcess) return;
    setLeavingPostProcess(true);
    persistStageOneDraft();
    router.push(`/dept-by-month?year=${encodeURIComponent(year)}&month=${encodeURIComponent(month)}`);
  }

  return (
    <WorkbenchFrame
      theme={theme}
      font={font}
      lang={locale}
      title={locale === "zh" ? "第一阶段：月度部门明细表生成" : "Stage 1: Monthly Department Detail Builder"}
      signature={TEXT.poweredBy}
      appearanceReady={appearanceReady}
      topLeading={
        <button type="button" className="settingsBtn subtleLinkBtn homeNavBtn" onClick={backToWorkbench} disabled={leavingHome}>
          <HomeIcon />
          <span>{locale === "zh" ? "回主工作台" : "Back to Workbench"}</span>
        </button>
      }
      topActions={
        <>
          <button
            type="button"
            className="settingsBtn subtleLinkBtn"
            onClick={goToPostProcess}
            disabled={leavingPostProcess}
          >
            <span>{locale === "zh" ? "生成当年累计汇总表和管理报告" : "Generate Annual Cumulative Summary"}</span>
            <ArrowIcon direction="right" />
          </button>
          <button type="button" className="settingsBtn" onClick={() => setSettingsOpen(true)} aria-label={TEXT.settingsOpen}>
            <span className="settingsIcon">⚙</span>
            <span>{TEXT.settings}</span>
          </button>
        </>
      }
    >
      <form ref={formRef} className="workArea" onSubmit={onSubmit}>
        <StageOneUploadPanel
          text={TEXT}
          submitLabel={locale === "zh" ? "开始解析" : "Start Parsing"}
          loadingLabel={locale === "zh" ? "正在解析..." : "Parsing..."}
          completeCount={completeCount}
          year={year}
          month={month}
          yearOptions={STAGE_ONE_YEAR_OPTIONS}
          monthOptions={STAGE_ONE_MONTH_OPTIONS}
          fileSlots={FILE_SLOTS}
          files={files}
          dragging={dragging}
          statusType={status.type}
          inputRefs={inputRefs}
          onYearChange={updateYear}
          onMonthChange={updateMonth}
          onDragChange={setDragging}
          onDrop={onDrop}
          onFileSelect={setFileToInput}
          onClearFile={clearFile}
          onHistoryClick={() => setHistoryOpen(true)}
        />

        <StageOneResultPanel
          text={TEXT}
          status={status}
          parsingLabel={parsingLabel}
          canExport={canExport}
          onExport={() => {
            void exportResultFile();
          }}
          revenuePanels={revenuePanels}
          revenueTotal={revenueTotal}
          revenueCardPublishTotal={revenueCardPublishTotal}
          revenueCardCostTotal={revenueCardCostTotal}
          u8Control={u8Control}
          payrollHeadcount={payrollHeadcount}
          payrollStatus={payrollStatus}
          tableRows={tableRows}
          fmtNum={fmtNum}
          fmtHeadcount={fmtHeadcount}
          fmtCell={fmtCell}
          statusHeadline={statusHeadline}
          payrollHeadline={payrollHeadline}
          companyStatusMark={companyStatusMark}
          onRevenueDetail={() => setDetailModal("revenue")}
          onU8Detail={() => setDetailModal("u8")}
        />
      </form>

      <StageOneDetailModal
        modalKind={detailModal}
        text={TEXT}
        revenuePanels={revenuePanels}
        revenueTotal={revenueTotal}
        u8Control={u8Control}
        fmtNum={fmtNum}
        statusHeadline={statusHeadline}
        onClose={() => setDetailModal(null)}
      />

      <WorkbenchPreferencesSettings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        locale={locale}
        onLocaleChange={setLocale}
        localeLabel={TEXT.settingsLang}
        localeOptions={LOCALE_OPTIONS.map((option) => ({
          value: option.value,
          label: STAGE_ONE_COPY[option.value][option.labelKey]
        }))}
        theme={theme}
        font={font}
        onThemeChange={setTheme}
        onFontChange={setFont}
        title={TEXT.settings}
        closeLabel={TEXT.settingsClose}
        themeLabel={TEXT.settingsTheme}
        fontLabel={TEXT.settingsFont}
        themeOptions={[
          { key: "mist", dot: "var(--theme-swatch-mist)", label: TEXT.themeMist },
          { key: "night", dot: "var(--theme-swatch-night)", label: TEXT.themeNight },
          { key: "consult", dot: "var(--theme-swatch-consult)", label: TEXT.themeConsult },
          { key: "amber", dot: "var(--theme-swatch-amber)", label: TEXT.themeAmber },
          { key: "berry", dot: "var(--theme-swatch-berry)", label: TEXT.themeBerry }
        ]}
        fontOptions={[
          { key: "sans", label: TEXT.fontSans },
          { key: "serif", label: TEXT.fontSerif },
          { key: "song", label: TEXT.fontSong }
        ]}
      />
      <HistoryModal
        open={historyOpen}
        kind="stage1"
        onClose={() => setHistoryOpen(false)}
        onLoadFiles={applyHistoryRecord}
      />
    </WorkbenchFrame>
  );
}
