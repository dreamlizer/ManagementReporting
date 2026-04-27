"use client";

import { DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { ArrowIcon } from "../_components/arrow-icon";
import { HistoryModal } from "../_components/history-modal";
import { HomeIcon } from "../_components/home-icon";
import { WorkbenchAppearanceSettings, useWorkbenchAppearance } from "../_components/workbench-appearance";
import { WorkbenchFrame } from "../_components/workbench-frame";
import {
  createDownloadPayloadAndCacheFromResponse,
  createDownloadPayloadFromCache,
  downloadPayload,
  type CachedDownloadPayload,
  parseJsonHeader,
  revokeDownloadPayload
} from "../_lib/download-payload";
import { HistoryRecord } from "../_lib/history-client";
import {
  ALL_MONTHS,
  cumulativeMonthLabel,
  extractMonthFromFileName,
  monthBadge,
  monthSlotKey,
  monthTitle
} from "../_lib/months";
import {
  consumeStageTwoDraft,
  peekStageTwoDraft,
  stageTwoDraftSignature,
  stashStageTwoDraft,
  type StageTwoParsedState
} from "../_lib/staged-files";
import { useTransitionRouter } from "../_lib/view-transitions";
import { StageTwoResultPanel } from "./result-panel";
import {
  AccumulatedOverview,
  ExportPayload,
  MonthFiles,
  QuarterMonth,
  ResultState,
  SlotKey,
  ValidationSummary
} from "./types";
import { StageTwoUploadPanel } from "./upload-panel";
import {
  buildOverviewCards,
  buildPendingCheck,
  fetchWithTimeout,
  fmtNum,
  fmtOverviewNum,
  hasAnyUploadedFile,
  isExcel,
  keepFilesWithinRange,
  middleEllipsis,
  monthLabel,
  numberClass,
  parseQuarterMonth,
  rowClassName,
  sortSheetChecks,
  statusMark
} from "./utils";

const YEAR_OPTIONS = Array.from({ length: 11 }, (_, index) => String(2020 + index));
const YEAR_SELECT_OPTIONS = YEAR_OPTIONS.map((value) => ({ value, label: value }));
const QUARTER_MONTHS: QuarterMonth[] = [...ALL_MONTHS];
const QUARTER_MONTH_OPTIONS = QUARTER_MONTHS.map((value) => ({
  value: String(value),
  label: cumulativeMonthLabel(value)
}));
const MONTH_META: Record<QuarterMonth, { key: SlotKey; badge: string; title: string }> = Object.fromEntries(
  QUARTER_MONTHS.map((month) => [
    month,
    {
      key: monthSlotKey(month),
      badge: monthBadge(month),
      title: monthTitle(month)
    }
  ])
) as Record<QuarterMonth, { key: SlotKey; badge: string; title: string }>;
export default function DeptByMonthPage() {
  const router = useTransitionRouter();
  const now = useMemo(() => new Date(), []);
  const defaultYear = String(Math.min(2030, Math.max(2020, now.getFullYear())));
  const { theme, setTheme, font, setFont } = useWorkbenchAppearance();
  const formRef = useRef<HTMLFormElement | null>(null);

  const [year, setYear] = useState(defaultYear);
  const [currentMonth, setCurrentMonth] = useState<QuarterMonth>(3);
  const [dragging, setDragging] = useState<"bulk" | null>(null);
  const [monthFiles, setMonthFiles] = useState<MonthFiles>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [leavingHome, setLeavingHome] = useState(false);
  const [leavingStageOne, setLeavingStageOne] = useState(false);
  const [status, setStatus] = useState<ResultState>({
    type: "idle",
    message: "先选择累计范围，再上传这一范围内任意月份的部门决算文件。"
  });
  const [summary, setSummary] = useState<ValidationSummary>({ notes: [], monthChecks: [], sheetChecks: [] });
  const [accumulatedOverview, setAccumulatedOverview] = useState<AccumulatedOverview | null>(null);
  const [accumulatedExportPayload, setAccumulatedExportPayload] = useState<ExportPayload | null>(null);
  const [exportPayload, setExportPayload] = useState<ExportPayload | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const routeYear = params.get("year");
    const routeMonth = parseQuarterMonth(params.get("month"));
    const autoRun = params.get("autoRun") === "1";

    if (routeYear && YEAR_OPTIONS.includes(routeYear)) setYear(routeYear);
    if (routeMonth) setCurrentMonth(routeMonth);

    const draft = consumeStageTwoDraft();
    if (!draft) return;

    if (YEAR_OPTIONS.includes(draft.year)) setYear(draft.year);
    setCurrentMonth(draft.month);
    const nextFiles = keepFilesWithinRange(draft.month, draft.files);
    setMonthFiles(nextFiles);
    stashStageTwoDraft({ year: draft.year, month: draft.month, files: nextFiles, parsed: draft.parsed });
    const draftSignature = stageTwoDraftSignature({ year: draft.year, month: draft.month, files: nextFiles });
    const parsed = draft.parsed?.signature === draftSignature ? draft.parsed : undefined;
    if (parsed?.summary) setSummary(parsed.summary as ValidationSummary);
    if (parsed?.output) setExportPayload(createDownloadPayloadFromCache(parsed.output));
    if (parsed?.accumulatedOverview) setAccumulatedOverview(parsed.accumulatedOverview as AccumulatedOverview);
    if (parsed?.accumulatedOutput) setAccumulatedExportPayload(createDownloadPayloadFromCache(parsed.accumulatedOutput));
    if (parsed?.statusMessage || parsed?.output) {
      setStatus({ type: "ok", message: parsed.statusMessage ?? `生成成功：${parsed.output?.fileName ?? "历史结果"}` });
    }

    if (autoRun && hasAnyUploadedFile(nextFiles, draft.month) && !parsed) {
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
    return () => {
      revokeDownloadPayload(accumulatedExportPayload);
    };
  }, [accumulatedExportPayload]);

  useEffect(() => {
    const hasFiles = QUARTER_MONTHS.some((month) => Boolean(monthFiles[month]));
    const currentDraft = peekStageTwoDraft();
    const draftHasFiles = currentDraft ? QUARTER_MONTHS.some((month) => Boolean(currentDraft.files[month])) : false;
    if (!hasFiles && draftHasFiles) return;

    stashStageTwoDraft({ year, month: currentMonth, files: monthFiles });
  }, [currentMonth, monthFiles, year]);

  function resetDerivedResult(nextMessage?: string) {
    revokeDownloadPayload(exportPayload);
    revokeDownloadPayload(accumulatedExportPayload);
    setExportPayload(null);
    setAccumulatedExportPayload(null);
    setSummary({ notes: [], monthChecks: [], sheetChecks: [] });
    setAccumulatedOverview(null);
    if (nextMessage) {
      setStatus({ type: "idle", message: nextMessage });
    }
  }

  function setRangeMonth(nextMonth: QuarterMonth) {
    setCurrentMonth(nextMonth);
    setMonthFiles((prev) => keepFilesWithinRange(nextMonth, prev));
    resetDerivedResult(`累计范围已切换为 ${cumulativeMonthLabel(nextMonth)}，可继续上传或直接解析已上传月份。`);
  }

  function updateYear(nextYear: string) {
    setYear(nextYear);
    resetDerivedResult("年份已切换，可继续上传或直接解析已上传月份。");
  }

  function removeMonthFile(month: QuarterMonth) {
    setMonthFiles((prev) => {
      const next = { ...prev };
      delete next[month];
      return next;
    });
    resetDerivedResult(`${monthLabel(month)} 文件已移除。`);
  }

  function clearAllMonthFiles() {
    setMonthFiles({});
    resetDerivedResult("已清空当前上传文件，可重新拖入新的月份文件。");
  }

  function applyHistoryRecord(record: HistoryRecord, loadedFiles: Record<string, File>) {
    const endMonth = parseQuarterMonth(String(record.endMonth ?? currentMonth)) ?? currentMonth;
    const nextFiles: MonthFiles = {};
    for (const fileEntry of record.files) {
      const month = parseQuarterMonth(String(fileEntry.month));
      const file = loadedFiles[fileEntry.key];
      if (!month || month > endMonth || !file || !isExcel(file)) continue;
      nextFiles[month] = file;
    }

    setYear(String(record.year));
    setCurrentMonth(endMonth);
    setMonthFiles(nextFiles);
    stashStageTwoDraft({ year: String(record.year), month: endMonth, files: nextFiles });
    const loadedText = Object.keys(nextFiles)
      .map(Number)
      .sort((left, right) => left - right)
      .map((month) => monthLabel(month as QuarterMonth))
      .join("、");
    resetDerivedResult(loadedText ? `已加载历史记录：${loadedText}。` : "历史记录已加载，但没有找到可用文件。");
  }

  function acceptUploadFiles(fileList: FileList | File[]) {
    const accepted: QuarterMonth[] = [];
    const updates: MonthFiles = {};
    let skippedCount = 0;

    for (const file of Array.from(fileList)) {
      if (!isExcel(file)) {
        skippedCount += 1;
        continue;
      }

      const detectedMonth = extractMonthFromFileName(file.name);
      if (!detectedMonth || detectedMonth > currentMonth) {
        skippedCount += 1;
        continue;
      }

      updates[detectedMonth] = file;
      accepted.push(detectedMonth);
    }

    if (accepted.length > 0) {
      resetDerivedResult();
      setMonthFiles((prev) => ({ ...prev, ...updates }));
      const acceptedText = Array.from(new Set(accepted))
        .sort((left, right) => left - right)
        .map((month) => monthLabel(month))
        .join("、");
      setStatus({
        type: "idle",
        message:
          skippedCount > 0
            ? `已接收 ${acceptedText}；另有 ${skippedCount} 个文件因超出 ${cumulativeMonthLabel(currentMonth)} 或格式不符被跳过。`
            : `已接收 ${acceptedText}，重复月份会自动替换。`
      });
      return;
    }

    setStatus({ type: "error", message: `未接收到可用文件。请确认文件名里包含月份，并且月份不晚于 ${cumulativeMonthLabel(currentMonth)}。` });
  }

  function onDropBulk(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(null);
    if (event.dataTransfer.files?.length) acceptUploadFiles(event.dataTransfer.files);
  }

  function buildMonthUploadFormData(includeMonthField = false) {
    const formData = new FormData();
    formData.append("year", year);
    if (includeMonthField) formData.append("month", String(currentMonth));
    for (const month of QUARTER_MONTHS.filter((item) => item <= currentMonth)) {
      const file = monthFiles[month];
      if (file) formData.append(MONTH_META[month].key, file);
    }
    return formData;
  }

  function applyAccumulatedSummaryHeader(response: Response) {
    const parsed = parseJsonHeader<{ overview?: AccumulatedOverview | null }>(response, "X-Accumulated-Summary");
    const overview = parsed?.overview ?? null;
    setAccumulatedOverview(overview);
    return overview;
  }

  function stashStageTwoParsedIfCurrent(parsedSignature: string, parsed: StageTwoParsedState) {
    const currentDraft = peekStageTwoDraft();
    if (!currentDraft || stageTwoDraftSignature(currentDraft) !== parsedSignature) return;
    stashStageTwoDraft({ year: currentDraft.year, month: currentDraft.month, files: currentDraft.files, parsed });
  }

  async function prepareManagementDashboard(parsedSignature: string, cachedParsed: StageTwoParsedState) {
    const pendingParsed = {
      ...cachedParsed,
      signature: parsedSignature,
      parsedAt: new Date().toISOString(),
      dashboardStatus: "pending" as const
    };
    stashStageTwoParsedIfCurrent(parsedSignature, pendingParsed);

    try {
      const response = await fetchWithTimeout(
        "/api/management-dashboard",
        { method: "POST", body: buildMonthUploadFormData(true) },
        "管理看板预生成超时。"
      );
      if (!response.ok) throw new Error("管理看板预生成失败。");
      const payload = (await response.json()) as { historyRecord?: { id?: string } };
      stashStageTwoParsedIfCurrent(parsedSignature, {
        ...pendingParsed,
        parsedAt: new Date().toISOString(),
        dashboardStatus: payload.historyRecord?.id ? "ready" : "error",
        dashboardHistoryId: payload.historyRecord?.id
      });
    } catch {
      stashStageTwoParsedIfCurrent(parsedSignature, {
        ...pendingParsed,
        parsedAt: new Date().toISOString(),
        dashboardStatus: "error"
      });
    }
  }

  async function refreshAccumulatedOverviewIfComplete(): Promise<{
    overview: AccumulatedOverview | null;
    output?: CachedDownloadPayload;
  } | null> {
    const complete = QUARTER_MONTHS.filter((month) => month <= currentMonth).every((month) => Boolean(monthFiles[month]));
    if (!complete) {
      setAccumulatedOverview(null);
      return { overview: null };
    }

    const response = await fetchWithTimeout(
      "/api/accumulated-settlement",
      {
        method: "POST",
        body: buildMonthUploadFormData(true)
      },
      "累计决算摘要同步超时，请稍后重试。"
    );

    if (!response.ok) {
      setAccumulatedOverview(null);
      return { overview: null };
    }

    const overview = applyAccumulatedSummaryHeader(response);
    const { payload, cached } = await createDownloadPayloadAndCacheFromResponse(response, `${year}年1~${currentMonth}月累计决算.xlsx`);
    setAccumulatedExportPayload((prev) => {
      revokeDownloadPayload(prev);
      return payload;
    });
    return { overview, output: cached };
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const uploadedMonths = QUARTER_MONTHS.filter((month) => month <= currentMonth && Boolean(monthFiles[month]));
    if (uploadedMonths.length === 0) {
      setStatus({ type: "error", message: `请先上传 ${cumulativeMonthLabel(currentMonth)} 范围内至少 1 个月的部门决算文件。` });
      return;
    }

    if (exportPayload) {
      revokeDownloadPayload(exportPayload);
      setExportPayload(null);
    }

    setStatus({ type: "loading", message: "正在读取已上传的月度决算并生成部门分月汇总表，请稍候..." });

    const formData = buildMonthUploadFormData();

    try {
      const response = await fetchWithTimeout(
        "/api/dept-by-month",
        { method: "POST", body: formData },
        "第二阶段解析超时，已主动中止。请先确认上传的是正式月度决算，再重试。"
      );
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        setSummary({ notes: [], monthChecks: [], sheetChecks: [] });
        setStatus({ type: "error", message: payload?.error ?? "生成失败，请检查上传文件。" });
        return;
      }

      const parsedSummary = parseJsonHeader<ValidationSummary>(response, "X-Validation-Summary") ?? {
        notes: [],
        monthChecks: [],
        sheetChecks: []
      };
      setSummary(parsedSummary);
      const { payload, cached } = await createDownloadPayloadAndCacheFromResponse(
        response,
        `${year}年1~${currentMonth}月部门分月汇总表.xlsx`
      );
      setExportPayload(payload);
      const parsedSignature = stageTwoDraftSignature({ year, month: currentMonth, files: monthFiles });
      const accumulatedCache = await refreshAccumulatedOverviewIfComplete().catch(() => {
        setAccumulatedOverview(null);
        return null;
      });
      const statusMessage = `生成成功：${payload.fileName}`;
      const parsedCache: StageTwoParsedState = {
        signature: parsedSignature,
        parsedAt: new Date().toISOString(),
        statusMessage,
        summary: parsedSummary,
        output: cached,
        accumulatedOverview: accumulatedCache?.overview ?? undefined,
        accumulatedOutput: accumulatedCache?.output,
        dashboardStatus: "pending"
      };
      stashStageTwoDraft({
        year,
        month: currentMonth,
        files: monthFiles,
        parsed: parsedCache
      });
      void prepareManagementDashboard(parsedSignature, parsedCache);
      setStatus({ type: "ok", message: statusMessage });
    } catch (error) {
      setSummary({ notes: [], monthChecks: [], sheetChecks: [] });
      setStatus({
        type: "error",
        message: error instanceof Error ? error.message : "请求失败，请确认本地预览服务正在运行。"
      });
    }
  }

  function exportResultFile() {
    if (!exportPayload) return;
    downloadPayload(exportPayload);
  }

  async function exportAccumulatedSettlement() {
    const missingMonths = QUARTER_MONTHS.filter((month) => month <= currentMonth && !monthFiles[month]);
    if (missingMonths.length > 0) {
      const monthText = missingMonths.map((month) => monthLabel(month)).join("、");
      setStatus({ type: "error", message: `导出累计决算前，请先补齐这些月份：${monthText}。` });
      return;
    }

    if (accumulatedExportPayload) {
      downloadPayload(accumulatedExportPayload);
      setStatus({ type: "ok", message: `累计决算已导出：${accumulatedExportPayload.fileName}` });
      return;
    }

    setStatus({ type: "loading", message: "正在导出累计决算，请稍候..." });

    try {
      const response = await fetchWithTimeout(
        "/api/accumulated-settlement",
        {
          method: "POST",
          body: buildMonthUploadFormData(true)
        },
        "导出累计决算表超时，已主动中止。请先确认当月与历史月文件是否完整，再重试。"
      );
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        setStatus({ type: "error", message: payload?.error ?? "累计决算导出失败，请检查上传文件。" });
        return;
      }

      const overview = applyAccumulatedSummaryHeader(response);
      const { payload, cached } = await createDownloadPayloadAndCacheFromResponse(response, `${year}年1~${currentMonth}月累计决算.xlsx`);
      setAccumulatedExportPayload((prev) => {
        revokeDownloadPayload(prev);
        return payload;
      });
      const currentSignature = stageTwoDraftSignature({ year, month: currentMonth, files: monthFiles });
      const currentParsed = peekStageTwoDraft()?.parsed;
      if (currentParsed?.signature === currentSignature) {
        stashStageTwoDraft({
          year,
          month: currentMonth,
          files: monthFiles,
          parsed: {
            ...currentParsed,
            accumulatedOverview: overview ?? undefined,
            accumulatedOutput: cached
          }
        });
      }
      downloadPayload(payload);
      setStatus({ type: "ok", message: `累计决算已导出：${payload.fileName}` });
    } catch (error) {
      setStatus({
        type: "error",
        message: error instanceof Error ? error.message : "累计决算导出失败，请确认本地预览服务正在运行。"
      });
    }
  }

  function openManagementDashboard() {
    if (!hasParsedResult) return;
    const draft = peekStageTwoDraft();
    const currentSignature = stageTwoDraftSignature({ year, month: currentMonth, files: monthFiles });
    stashStageTwoDraft({ year, month: currentMonth, files: monthFiles });
    const historyId =
      draft?.parsed?.signature === currentSignature && draft.parsed.dashboardStatus === "ready"
        ? draft.parsed.dashboardHistoryId
        : "";
    const target = historyId
      ? `/management-dashboard?historyId=${encodeURIComponent(historyId)}`
      : `/management-dashboard?year=${encodeURIComponent(year)}&month=${currentMonth}`;
    router.push(target);
  }

  function backToWorkbench() {
    if (leavingHome) return;
    setLeavingHome(true);
    stashStageTwoDraft({ year, month: currentMonth, files: monthFiles });
    router.push("/");
  }

  function backToStageOne() {
    if (leavingStageOne) return;
    setLeavingStageOne(true);
    stashStageTwoDraft({ year, month: currentMonth, files: monthFiles });
    router.push(`/stage-one?year=${encodeURIComponent(year)}&month=${currentMonth}`);
  }

  const relevantMonths = QUARTER_MONTHS.filter((month) => month <= currentMonth);
  const hasParsedResult = status.type === "ok" && Boolean(exportPayload);
  const canExportResult = hasParsedResult;
  const canExportAccumulated = hasParsedResult && relevantMonths.every((month) => Boolean(monthFiles[month]));
  const completeCount = relevantMonths.filter((month) => Boolean(monthFiles[month])).length;
  const uploadedFiles = relevantMonths.flatMap((month) => {
    const file = monthFiles[month];
    return file ? [{ month, file }] : [];
  });
  const monthGroups = relevantMonths.map((month) => ({
    month,
    check: summary.monthChecks.find((item) => item.month === month) ?? buildPendingCheck(month, monthFiles[month]),
    rows: sortSheetChecks(summary.sheetChecks.filter((item) => item.month === month))
  }));
  const overviewCards = buildOverviewCards(status, accumulatedOverview, fmtOverviewNum);

  return (
    <WorkbenchFrame
      theme={theme}
      font={font}
      lang="zh-CN"
      title="第二阶段：生成当年累计汇总表和管理报告"
      headerClassName="processTopCard"
      topLeading={
        <button type="button" className="settingsBtn subtleLinkBtn homeNavBtn" onClick={backToWorkbench} disabled={leavingHome}>
          <HomeIcon />
          <span>回主工作台</span>
        </button>
      }
      topActions={
        <>
          <button type="button" className="settingsBtn subtleLinkBtn backBtn" onClick={backToStageOne} disabled={leavingStageOne}>
            <ArrowIcon direction="left" />
            <span>回第一阶段</span>
          </button>
          <button type="button" className="settingsBtn" onClick={() => setSettingsOpen(true)} aria-label="打开设置">
            <span className="settingsIcon">⚙</span>
            <span>设置</span>
          </button>
        </>
      }
    >
      <form ref={formRef} className="workArea processWorkArea" onSubmit={onSubmit}>
        <StageTwoUploadPanel
          year={year}
          currentMonth={currentMonth}
          completeCount={completeCount}
          uploadedFiles={uploadedFiles}
          dragging={dragging}
          statusType={status.type}
          yearOptions={YEAR_SELECT_OPTIONS}
          monthOptions={QUARTER_MONTH_OPTIONS}
          monthLabel={monthLabel}
          middleEllipsis={middleEllipsis}
          onYearChange={updateYear}
          onMonthChange={(value) => setRangeMonth(parseQuarterMonth(value) ?? currentMonth)}
          onDragChange={setDragging}
          onDrop={onDropBulk}
          onFilesSelect={acceptUploadFiles}
          onRemoveMonthFile={removeMonthFile}
          onClearAllFiles={clearAllMonthFiles}
          onHistoryClick={() => setHistoryOpen(true)}
        />

        <StageTwoResultPanel
          year={year}
          status={status}
          exportPayload={exportPayload}
          canExportResult={canExportResult}
          canExportAccumulated={canExportAccumulated}
          overviewCards={overviewCards}
          monthGroups={monthGroups}
          fmtNum={fmtNum}
          numberClass={numberClass}
          statusMark={statusMark}
          rowClassName={rowClassName}
          canOpenDashboard={hasParsedResult}
          onOpenDashboard={openManagementDashboard}
          onExportAccumulated={() => {
            void exportAccumulatedSettlement();
          }}
          onExport={exportResultFile}
        />
      </form>

      <WorkbenchAppearanceSettings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        font={font}
        onThemeChange={setTheme}
        onFontChange={setFont}
      />
      <HistoryModal
        open={historyOpen}
        kind="stage2"
        onClose={() => setHistoryOpen(false)}
        onLoadFiles={applyHistoryRecord}
      />
    </WorkbenchFrame>
  );
}
