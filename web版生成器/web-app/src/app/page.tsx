"use client";

import { ChangeEvent, DragEvent, useEffect, useRef, useState } from "react";
import { AnimatedSelect } from "./_components/animated-select";
import { ArrowIcon } from "./_components/arrow-icon";
import { HistoryModal } from "./_components/history-modal";
import { WorkbenchAppearanceSettings, useWorkbenchAppearance } from "./_components/workbench-appearance";
import { WorkbenchFrame } from "./_components/workbench-frame";
import {
  STAGE_ONE_SOURCE_ACCEPT,
  STAGE_TWO_MONTHLY_ACCEPT,
  isExpectedStageOneFileName,
  isStageOneSourceExcel,
  isStageTwoMonthlyExcel,
  monthTokenInFileName
} from "./_lib/file-rules";
import {
  ALL_MONTHS,
  CUMULATIVE_MONTH_SELECT_OPTIONS,
  MONTH_SELECT_OPTIONS,
  YEAR_SELECT_OPTIONS,
  cumulativeMonthLabel,
  extractMonthFromFileName,
  monthLabel as formatMonthLabel,
  parseMonthNumber
} from "./_lib/months";
import { middleEllipsis } from "./_lib/text";
import { HistoryKind, HistoryRecord } from "./_lib/history-client";
import {
  QuarterMonth,
  StageOneFileKey,
  consumeStageTwoDraft,
  peekStageOneDraft,
  peekStageTwoDraft,
  stageOneDraftSignature,
  stageTwoDraftSignature,
  stashStageOneDraft,
  stashStageTwoDraft
} from "./_lib/staged-files";
import { useTransitionRouter } from "./_lib/view-transitions";

const STAGE_ONE_SLOTS: Array<{ key: StageOneFileKey; title: string; hint: string }> = [
  { key: "revenue", title: "发布额成本明细", hint: "拖拽 Excel 到此处，或点击选择" },
  { key: "u8", title: "U8 运营费用", hint: "拖拽 Excel 到此处，或点击选择" },
  { key: "payroll", title: "法人表（扣个税版）", hint: "拖拽 Excel 到此处，或点击选择" }
];

const QUARTER_MONTHS: QuarterMonth[] = [...ALL_MONTHS];
const YEAR_OPTIONS = YEAR_SELECT_OPTIONS;
const MONTH_OPTIONS = MONTH_SELECT_OPTIONS;
const QUARTER_MONTH_OPTIONS = CUMULATIVE_MONTH_SELECT_OPTIONS;
const STAGE_TWO_MONTH_COLUMNS: Array<{ label: string; months: QuarterMonth[] }> = [
  { label: "1~4月", months: [1, 2, 3, 4] },
  { label: "5~8月", months: [5, 6, 7, 8] },
  { label: "9~12月", months: [9, 10, 11, 12] }
];
const DEMO_BRAND_STORAGE_KEY = "st-report-demo-brand";
const DEMO_BRAND_CLICK_THRESHOLD = 5;
const DEMO_BRAND_CLICK_WINDOW_MS = 5000;
const DEMO_BRAND_NAME = "星矩智造";

function monthLabel(month: QuarterMonth) {
  return formatMonthLabel(month);
}

function keepFilesWithinRange(limitMonth: QuarterMonth, files: Partial<Record<QuarterMonth, File>>) {
  const next: Partial<Record<QuarterMonth, File>> = {};
  for (const month of QUARTER_MONTHS) {
    if (month <= limitMonth && files[month]) next[month] = files[month];
  }
  return next;
}

function stageOneSlotTitle(key: StageOneFileKey) {
  return STAGE_ONE_SLOTS.find((slot) => slot.key === key)?.title ?? key;
}

function stageOneFileIssue(key: StageOneFileKey, file: File | undefined, month: string) {
  if (!file) return "";
  if (!isStageOneSourceExcel(file)) return "只支持 .xls 或 .xlsx 文件。";
  if (!isExpectedStageOneFileName(key, file.name)) {
    return `文件名称疑似不匹配，请上传“${stageOneSlotTitle(key)}”。`;
  }
  if ((key === "u8" || key === "payroll") && !monthTokenInFileName(file.name, month)) {
    return `文件月份与当前报表月份不一致：当前选择 ${Number(month)}月。`;
  }
  return "";
}

function UsageGuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;

  return (
    <div className="modalScrim usageGuideScrim" onClick={onClose}>
      <div className="usageGuideModal" role="dialog" aria-modal="true" aria-labelledby="usageGuideTitle" onClick={(event) => event.stopPropagation()}>
        <div className="usageGuideHead">
          <div>
            <h3 id="usageGuideTitle">管理报表生成工具使用说明</h3>
            <p>这份说明按实际工作顺序写：先把单月数据做对，再把多个单月结果汇总成累计报表和管理报告。</p>
          </div>
          <button type="button" className="settingsBtn usageGuideCloseBtn" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="usageGuideBody">
          <section className="usageGuideSection usageGuideIntro">
            <h4>一、这个工具是做什么的</h4>
            <p>
              这个工具分成两个阶段。第一阶段处理“某一个月”的来源数据，产出这个月的部门决算/部门明细结果；第二阶段处理“从 1 月累计到某个月”的多个月结果，产出当年累计汇总表、部门分月汇总表和管理报告。
            </p>
            <p>
              可以把它理解成一条流水线：先把每个月的基础表做准确，再把已经确认过的月份放到第二阶段累计。第一阶段是打底，第二阶段是汇总和管理口径展示。
            </p>
            <div className="usageGuideFlow">
              <span>来源表</span>
              <b>第一阶段生成单月结果</b>
              <b>第二阶段累计汇总</b>
              <span>导出正式报表</span>
            </div>
          </section>

          <section className="usageGuideSection">
            <h4>二、开始前先确认三件事</h4>
            <ol>
              <li>确认报表年份和月份。第一阶段选的是单月，例如 2026 年 3 月；第二阶段选的是累计期间，例如 1~3 月。</li>
              <li>确认文件是正式来源文件，不要混入草稿、旧版、不同月份或不同口径的文件。</li>
              <li>尽量保留规范文件名。系统会根据文件名识别类型和月份，文件名越清楚，越不容易放错位置。</li>
            </ol>
            <p>文件只在浏览器当前会话里暂存，用来完成本地解析和页面切换恢复。你主动删除、清空或刷新浏览器会话后，再按实际页面状态重新上传即可。</p>
          </section>

          <section className="usageGuideSection">
            <h4>三、第一阶段：生成当月部门明细表</h4>
            <p>第一阶段的目标是把一个月的基础数据处理准确。进入第一阶段前，先在首页选择年份和月份，再上传这个月份对应的来源表。</p>
            <div className="usageGuideChecklist">
              <b>需要上传的文件</b>
              <ul>
                <li>发布额成本明细：主要用于读取发布额、成本、毛利和部门/业务归属。</li>
                <li>U8 运营费用：主要用于读取费用科目、金额、部门归属和费用口径。</li>
                <li>法人表（扣个税版）：主要用于读取工资、奖金、社保、公积金、人力成本等人员相关数据。</li>
              </ul>
            </div>
            <p>如果只是想先检查某一类来源数据，可以只上传其中一份进行预校；如果要产出正式的当月部门明细结果，建议三份文件都上传齐，再点击“开始解析”。</p>
            <p>解析完成后，先看页面右侧的状态提示和关键汇总卡片，再看每个核对区域右侧是否出现绿色对勾。绿色对勾表示当前核对项通过；如果出现警示、差异或没有通过，就需要回看月份、文件版本、来源数据或映射关系。</p>
            <p>第一阶段的重点不是“能导出”就结束，而是要确认单月结果可信。只有单月结果已经核对通过，才建议拿去做第二阶段累计。</p>
          </section>

          <section className="usageGuideSection">
            <h4>四、第二阶段：生成累计汇总表和管理报告</h4>
            <p>第二阶段处理的是累计期间。比如选择 1~8 月，就表示要把 1 月到 8 月的部门决算结果放在一起，生成累计口径的汇总结果。</p>
            <p>这里上传的文件通常是第一阶段已经生成并核对过的各月部门决算文件。你可以一次拖入多个文件，系统会从文件名识别月份，并自动放到对应月份的位置。</p>
            <ul>
              <li>如果当前期间是 1~8 月，系统只接收 1 月到 8 月范围内的文件。</li>
              <li>如果同一个月份重复上传，新的文件会替换旧文件。</li>
              <li>右侧 1~4 月、5~8 月、9~12 月只是为了方便查看归类，不代表处理逻辑不同。</li>
              <li>上传不完整也可以先解析已有月份；但导出完整累计决算表前，建议把期间内月份补齐。</li>
            </ul>
            <p>解析完成后，先看顶部总览卡片：累计发布额、累计毛利、累计人力成本、累计利润或亏损。这些数字用于快速判断结果是否大体合理。</p>
            <p>然后逐月展开“部门决算明细表核对”。每个月标题右侧的绿色对勾表示该月当前核对通过；展开后可以继续看部门映射、发布额、毛利、人力成本、利润等细项是否符合预期。</p>
          </section>

          <section className="usageGuideSection">
            <h4>五、应该如何核对</h4>
            <p>核对时建议按“先大后小”的顺序，不要一上来就陷入明细。</p>
            <ol>
              <li>先看月份和期间是否正确。很多异常不是公式问题，而是月份选错或文件放错。</li>
              <li>再看顶部汇总数字是否符合业务直觉，例如发布额、毛利、人力成本、利润方向是否异常。</li>
              <li>接着看绿色对勾。没有对勾或出现警示时，优先检查来源文件、文件名、月份和映射关系。</li>
              <li>最后看展开明细，确认部门口径、费用归属和累计加总是否符合管理报表口径。</li>
            </ol>
            <p>如果第一阶段结果还没有确认通过，不建议直接进入第二阶段做累计；否则第二阶段只是把前面的错误继续放大。</p>
          </section>

          <section className="usageGuideSection">
            <h4>六、导出和常见注意事项</h4>
            <ul>
              <li>导出按钮通常在解析成功后才会亮起。只上传文件但没有解析时，不要把旧导出结果当成新结果。</li>
              <li>“部门分月汇总表”更适合核对每个月和每个部门的明细。</li>
              <li>“累计决算表”更适合查看累计口径结果，并通过中间层工作表追溯每月来源。</li>
              <li>如果结果明显不对，优先检查文件月份、文件版本、累计期间和是否重复上传了错误文件。</li>
              <li>如果切换阶段后回到原页面，已上传文件会尽量保留；如果你主动清空或浏览器会话重置，则需要重新上传。</li>
            </ul>
            <p className="usageGuideSummary">推荐新人流程：选月份，上传第一阶段三份来源表，解析并核对单月结果；确认通过后，进入第二阶段上传对应月份结果，解析、逐月核对，最后导出正式报表。</p>
          </section>
        </div>
      </div>
    </div>
  );
}

export default function HomePage() {
  const router = useTransitionRouter();
  const defaultYear = "2026";
  const defaultStageOneMonth = "3";
  const defaultStageTwoMonth: QuarterMonth = parseMonthNumber(defaultStageOneMonth) ?? 3;

  const [stageOneYear, setStageOneYear] = useState(defaultYear);
  const [stageOneMonth, setStageOneMonth] = useState(defaultStageOneMonth);
  const [stageTwoYear, setStageTwoYear] = useState(defaultYear);
  const [stageTwoMonth, setStageTwoMonth] = useState<QuarterMonth>(defaultStageTwoMonth);
  const [stageOneFiles, setStageOneFiles] = useState<Partial<Record<StageOneFileKey, File>>>({});
  const [stageTwoFiles, setStageTwoFiles] = useState<Partial<Record<QuarterMonth, File>>>({});
  const [stageTwoHint, setStageTwoHint] = useState(`当前支持一次拖入 ${cumulativeMonthLabel(defaultStageTwoMonth)} 的部门决算文件。`);
  const [launchingStage, setLaunchingStage] = useState<"stage1" | "stage2" | "budget" | "rolling" | null>(null);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [historyKind, setHistoryKind] = useState<HistoryKind | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [demoBrandEnabled, setDemoBrandEnabled] = useState(false);
  const demoBrandClickRef = useRef({ count: 0, lastClickAt: 0 });
  const { theme, setTheme, font, setFont, appearanceReady } = useWorkbenchAppearance();

  const stageTwoReadyCount = QUARTER_MONTHS.filter((month) => month <= stageTwoMonth && stageTwoFiles[month]).length;
  const stageOneHasFiles = Object.keys(stageOneFiles).length > 0;
  const stageTwoHasFiles = QUARTER_MONTHS.some((month) => month <= stageTwoMonth && Boolean(stageTwoFiles[month]));
  const stageOneAlreadyParsed =
    stageOneHasFiles &&
    peekStageOneDraft()?.parsed?.signature ===
      stageOneDraftSignature({ year: stageOneYear, month: stageOneMonth, files: stageOneFiles });
  const stageTwoAlreadyParsed =
    stageTwoHasFiles &&
    peekStageTwoDraft()?.parsed?.signature ===
      stageTwoDraftSignature({ year: stageTwoYear, month: stageTwoMonth, files: stageTwoFiles });

  useEffect(() => {
    try {
      setDemoBrandEnabled(window.localStorage.getItem(DEMO_BRAND_STORAGE_KEY) === "1");
    } catch {
      setDemoBrandEnabled(false);
    }
  }, []);

  function persistDemoBrandMode(enabled: boolean) {
    try {
      window.localStorage.setItem(DEMO_BRAND_STORAGE_KEY, enabled ? "1" : "0");
    } catch {
      // Local storage may be unavailable in restricted browser contexts.
    }
  }

  function onHomeLogoClick() {
    const now = Date.now();
    const prev = demoBrandClickRef.current;
    const nextCount = now - prev.lastClickAt <= DEMO_BRAND_CLICK_WINDOW_MS ? prev.count + 1 : 1;
    demoBrandClickRef.current = { count: nextCount, lastClickAt: now };

    if (nextCount < DEMO_BRAND_CLICK_THRESHOLD) return;

    demoBrandClickRef.current = { count: 0, lastClickAt: 0 };
    setDemoBrandEnabled((enabled) => {
      const next = !enabled;
      persistDemoBrandMode(next);
      return next;
    });
  }

  useEffect(() => {
    const draft = peekStageOneDraft();
    if (!draft) return;

    if (YEAR_OPTIONS.some((option) => option.value === draft.year)) setStageOneYear(draft.year);
    if (MONTH_OPTIONS.some((option) => option.value === String(Number(draft.month)))) setStageOneMonth(String(Number(draft.month)));
    setStageOneFiles(draft.files);
  }, []);

  useEffect(() => {
    if (Object.keys(stageOneFiles).length === 0) return;
    stashStageOneDraft({
      year: stageOneYear,
      month: stageOneMonth,
      files: stageOneFiles
    });
  }, [stageOneFiles, stageOneMonth, stageOneYear]);

  useEffect(() => {
    const draft = consumeStageTwoDraft();
    if (!draft) return;

    if (YEAR_OPTIONS.some((option) => option.value === draft.year)) setStageTwoYear(draft.year);
    setStageTwoMonth(draft.month);
    const nextFiles = keepFilesWithinRange(draft.month, draft.files);
    setStageTwoFiles(nextFiles);
    if (Object.keys(nextFiles).length > 0) {
      const loadedText = Object.keys(nextFiles)
        .map(Number)
        .sort((left, right) => left - right)
        .map((month) => monthLabel(month as QuarterMonth))
        .join("、");
      setStageTwoHint(`已恢复 ${loadedText} 的已上传文件。`);
    }
    stashStageTwoDraft({ year: draft.year, month: draft.month, files: nextFiles, parsed: draft.parsed });
  }, []);

  function setStageOneFile(key: StageOneFileKey, file: File) {
    if (!isStageOneSourceExcel(file)) return;
    setStageOneFiles((prev) => ({ ...prev, [key]: file }));
  }

  function clearStageOneFile(key: StageOneFileKey) {
    setStageOneFiles((prev) => {
      const next = { ...prev };
      delete next[key];
      stashStageOneDraft({ year: stageOneYear, month: stageOneMonth, files: next });
      return next;
    });
  }

  function updateStageTwoRange(nextMonth: QuarterMonth) {
    setStageTwoMonth(nextMonth);
    setStageTwoFiles((prev) => keepFilesWithinRange(nextMonth, prev));
    setStageTwoHint(`当前支持一次拖入 ${cumulativeMonthLabel(nextMonth)} 的部门决算文件，重复月份会自动替换。`);
  }

  function removeStageTwoMonthFile(month: QuarterMonth) {
    setStageTwoFiles((prev) => {
      const next = { ...prev };
      delete next[month];
      return next;
    });
    setStageTwoHint(`${monthLabel(month)} 文件已移除。`);
  }

  function clearStageTwoGroup(months: QuarterMonth[]) {
    const monthsInRange = months.filter((month) => month <= stageTwoMonth && Boolean(stageTwoFiles[month]));
    if (monthsInRange.length === 0) return;

    setStageTwoFiles((prev) => {
      const next = { ...prev };
      for (const month of monthsInRange) delete next[month];
      return next;
    });

    const clearedText = monthsInRange.map((month) => monthLabel(month)).join("、");
    setStageTwoHint(`已清空 ${clearedText} 的已上传文件。`);
  }

  function acceptStageTwoFiles(fileList: FileList | File[]) {
    const accepted: QuarterMonth[] = [];
    const updates: Partial<Record<QuarterMonth, File>> = {};
    let skippedOutOfRange = 0;
    let skippedInvalid = 0;

    for (const file of Array.from(fileList)) {
      if (!isStageTwoMonthlyExcel(file)) {
        skippedInvalid += 1;
        continue;
      }

      const detectedMonth = extractMonthFromFileName(file.name);
      if (!detectedMonth || detectedMonth > stageTwoMonth) {
        skippedOutOfRange += 1;
        continue;
      }

      updates[detectedMonth] = file;
      accepted.push(detectedMonth);
    }

    if (accepted.length > 0) {
      setStageTwoFiles((prev) => ({ ...prev, ...updates }));
    }

    if (accepted.length > 0) {
      const acceptedText = Array.from(new Set(accepted))
        .sort((left, right) => left - right)
        .map((month) => monthLabel(month))
        .join("、");
      const skippedTotal = skippedOutOfRange + skippedInvalid;
      setStageTwoHint(
        skippedTotal > 0
          ? `已加入 ${acceptedText}；另有 ${skippedTotal} 个文件因月份超出 ${cumulativeMonthLabel(stageTwoMonth)} 或格式不符被跳过。`
          : `已加入 ${acceptedText}，后续重复上传同月份时会直接替换。`
      );
      return;
    }

    if (skippedOutOfRange > 0 || skippedInvalid > 0) {
      setStageTwoHint(`未接收新文件。请确认文件名里包含月份，并且月份不晚于 ${cumulativeMonthLabel(stageTwoMonth)}。`);
    }
  }

  function onStageOneMonthChange(value: string) {
    setStageOneMonth(value);
    const syncedMonth = parseMonthNumber(value);
    if (syncedMonth) updateStageTwoRange(syncedMonth);
  }

  function onStageOneDrop(key: StageOneFileKey, event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDraggingKey(null);
    const file = event.dataTransfer.files?.[0];
    if (file) setStageOneFile(key, file);
  }

  function onStageTwoDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDraggingKey(null);
    if (event.dataTransfer.files?.length) acceptStageTwoFiles(event.dataTransfer.files);
  }

  function onPickStageOne(key: StageOneFileKey, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) setStageOneFile(key, file);
    event.currentTarget.value = "";
  }

  function onPickStageTwo(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files?.length) acceptStageTwoFiles(event.target.files);
    event.currentTarget.value = "";
  }

  function launchStageOne() {
    stashStageOneDraft({
      year: stageOneYear,
      month: stageOneMonth,
      files: stageOneFiles
    });

    setLaunchingStage("stage1");
    const autoRun = stageOneHasFiles && !stageOneAlreadyParsed ? "&autoRun=1" : "";
    router.push(`/stage-one?year=${encodeURIComponent(stageOneYear)}&month=${encodeURIComponent(stageOneMonth)}${autoRun}`);
  }

  function launchStageTwo() {
    stashStageTwoDraft({
      year: stageTwoYear,
      month: stageTwoMonth,
      files: stageTwoFiles
    });

    setLaunchingStage("stage2");
    const autoRun = stageTwoHasFiles && !stageTwoAlreadyParsed ? "&autoRun=1" : "";
    router.push(`/dept-by-month?year=${encodeURIComponent(stageTwoYear)}&month=${stageTwoMonth}${autoRun}`);
  }

  function launchBudget() {
    setLaunchingStage("budget");
    router.push("/budget");
  }

  function launchBudgetHistory() {
    setLaunchingStage("budget");
    router.push("/budget?history=latest");
  }

  function launchRollingBudget() {
    setLaunchingStage("rolling");
    router.push("/rolling-budget");
  }

  function applyStageOneHistory(record: HistoryRecord, loadedFiles: Record<string, File>) {
    const nextFiles: Partial<Record<StageOneFileKey, File>> = {};
    for (const slot of STAGE_ONE_SLOTS) {
      const file = loadedFiles[slot.key];
      if (file && isStageOneSourceExcel(file)) nextFiles[slot.key] = file;
    }
    if (record.year) setStageOneYear(String(record.year));
    if (record.month) {
      const nextMonth = String(record.month);
      setStageOneMonth(nextMonth);
      const syncedMonth = parseMonthNumber(nextMonth);
      if (syncedMonth) updateStageTwoRange(syncedMonth);
    }
    setStageOneFiles(nextFiles);
    stashStageOneDraft({ year: String(record.year), month: String(record.month ?? stageOneMonth), files: nextFiles });
  }

  function applyStageTwoHistory(record: HistoryRecord, loadedFiles: Record<string, File>) {
    const endMonth = parseMonthNumber(String(record.endMonth ?? record.month ?? stageTwoMonth)) ?? stageTwoMonth;
    const nextFiles: Partial<Record<QuarterMonth, File>> = {};
    for (const fileEntry of record.files) {
      const month = parseMonthNumber(String(fileEntry.month));
      const file = loadedFiles[fileEntry.key];
      if (month && file && isStageTwoMonthlyExcel(file)) nextFiles[month] = file;
    }
    setStageTwoYear(String(record.year));
    setStageTwoMonth(endMonth);
    setStageTwoFiles(keepFilesWithinRange(endMonth, nextFiles));
    const loadedText = Object.keys(nextFiles)
      .map(Number)
      .sort((left, right) => left - right)
      .map((month) => formatMonthLabel(month as QuarterMonth))
      .join("、");
    setStageTwoHint(loadedText ? `已从历史记录加载 ${loadedText} 的部门决算文件。` : "历史记录已加载，但没有找到可用文件。");
    stashStageTwoDraft({ year: String(record.year), month: endMonth, files: keepFilesWithinRange(endMonth, nextFiles) });
  }

  function openDashboardHistory(record: HistoryRecord) {
    setHistoryKind(null);
    router.push(`/management-dashboard?historyId=${encodeURIComponent(record.id)}`);
  }

  return (
    <WorkbenchFrame
      theme={theme}
      font={font}
      lang="zh-CN"
      mainClassName="workbenchHome"
      safeTag="本地处理，不上传云端"
      appearanceReady={appearanceReady}
      title={
        <span className="homeFrameTitle" onClick={onHomeLogoClick}>
          <button
            type="button"
            className={`homeFrameLogo ${demoBrandEnabled ? "isDemoBrand" : ""}`}
            onClick={(event) => {
              event.stopPropagation();
              onHomeLogoClick();
            }}
            aria-label={demoBrandEnabled ? `${DEMO_BRAND_NAME} 演示品牌` : "SequelMedia 盛拓传媒"}
          >
            {demoBrandEnabled ? (
              <span className="homeFrameDemoLogo">{DEMO_BRAND_NAME}</span>
            ) : (
              <img className="homeFrameLogoImage" src="/sequelmedia-logo.svg" alt="" aria-hidden="true" />
            )}
          </button>
          <span className="homeFrameTitleText">管理报表生成引擎</span>
        </span>
      }
      topActions={
        <>
          <button type="button" className="settingsBtn guideBtn" onClick={() => setGuideOpen(true)} aria-label="打开使用说明">
            <span>使用说明</span>
          </button>
          <button type="button" className="settingsBtn" onClick={() => setSettingsOpen(true)} aria-label="打开设置">
            <span className="settingsIcon">⚙</span>
            <span>设置</span>
          </button>
        </>
      }
    >
      <section className="homeOpenStageStack">
        <article className={`panel homeOpenStage ${launchingStage === "stage1" ? "isLaunching" : ""}`}>
          <div className="homeOpenStageHead">
            <div className="homeStageCopy">
              <span className="homeStageNo">01</span>
              <div>
                <h2>第一阶段 · 生成当月部门明细表</h2>
              </div>
            </div>

            <div className="homeStageControls">
              <div className="homePeriodInline">
                <span>报表月份</span>
                <AnimatedSelect value={stageOneYear} options={YEAR_OPTIONS} onChange={setStageOneYear} ariaLabel="第一阶段年份" />
                <AnimatedSelect value={stageOneMonth} options={MONTH_OPTIONS} onChange={onStageOneMonthChange} ariaLabel="第一阶段月份" />
              </div>
            </div>
          </div>

          <div className="homeStageFlow">
            <div className="homeStageContent">
              <div className="homeInlineDropRail homeInlineDropRail3">
                {STAGE_ONE_SLOTS.map((slot) => {
                  const file = stageOneFiles[slot.key];
                  const issue = stageOneFileIssue(slot.key, file, stageOneMonth);
                  return (
                    <div key={slot.key} className={`dropItem homeDropItem stageOneDropItem ${issue ? "hasIssue" : ""}`}>
                      <div className="dropHead">
                        <div className="dropTitle" title={slot.title}>
                          {slot.title}
                        </div>
                        <div className={`fileTag ${file ? "ready" : ""} ${issue ? "warn" : ""}`} title={file?.name ?? "未选择文件"}>
                          {issue ? "需确认" : file ? "已选择文件" : "未选择文件"}
                        </div>
                      </div>

                      <label
                        className={`dropZone ${draggingKey === slot.key ? "active" : ""} ${file ? "ready hasFile" : ""} ${issue ? "issue" : ""}`}
                        onDragOver={(event) => {
                          event.preventDefault();
                          setDraggingKey(slot.key);
                        }}
                        onDragLeave={() => setDraggingKey(null)}
                        onDrop={(event) => onStageOneDrop(slot.key, event)}
                      >
                        <input type="file" accept={STAGE_ONE_SOURCE_ACCEPT} onChange={(event) => onPickStageOne(slot.key, event)} />
                        {file ? (
                          <>
                            <button
                              type="button"
                              className="dropClearBtn"
                              aria-label={`清除${slot.title}`}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                clearStageOneFile(slot.key);
                              }}
                            >
                              清除
                            </button>
                            <span className="dropReadyMark">已放入文件</span>
                            <strong className="dropFileName" title={file.name}>
                              {middleEllipsis(file.name, 42)}
                            </strong>
                            <span className="dropReplaceHint">再次拖入或选择文件以替换当前文件</span>
                            <span className="pickBtn pickBtnCompact">更换文件</span>
                            {issue ? <span className="dropIssueHint">{issue}</span> : null}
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
            </div>

            <div className="homeRailAction">
              <div className="homeHistoryActionStack">
                <button type="button" className="homeLaunchBtn" onClick={launchStageOne} disabled={launchingStage !== null}>
                  <span>{stageOneAlreadyParsed ? "进入第一阶段" : "开始解析"}</span>
                  <ArrowIcon direction="right" />
                </button>
                <button type="button" className="homeHistoryBtn" onClick={() => setHistoryKind("stage1")}>
                  加载历史记录
                </button>
              </div>
            </div>
          </div>
        </article>

        <article className={`panel homeOpenStage ${launchingStage === "stage2" ? "isLaunching" : ""}`}>
          <div className="homeOpenStageHead">
            <div className="homeStageCopy">
              <span className="homeStageNo">02</span>
              <div>
                <h2>第二阶段 · 生成当年累计汇总表和管理报告</h2>
              </div>
            </div>

            <div className="homeStageControls">
              <div className="homePeriodInline">
                <span>报表期间</span>
                <AnimatedSelect value={stageTwoYear} options={YEAR_OPTIONS} onChange={setStageTwoYear} ariaLabel="第二阶段年份" />
                <AnimatedSelect
                  value={String(stageTwoMonth)}
                  options={QUARTER_MONTH_OPTIONS}
                  onChange={(value) => {
                    const nextMonth = parseMonthNumber(value) ?? stageTwoMonth;
                    updateStageTwoRange(nextMonth);
                  }}
                  ariaLabel="第二阶段累计月份"
                />
              </div>
            </div>
          </div>

          <div className="homeStageFlow">
            <div className="homeStageContent">
              <div className="homeStageTwoLayout">
                <div className="dropItem homeDropItem homeStageTwoDropCard">
                  <div className="dropHead">
                    <div className="dropTitle">上传 {cumulativeMonthLabel(stageTwoMonth)} 部门决算</div>
                    <div className={`fileTag ${stageTwoReadyCount > 0 ? "ready" : ""}`} title={stageTwoReadyCount > 0 ? `${stageTwoReadyCount}/${stageTwoMonth} 已上传` : "尚未上传文件"}>
                      {stageTwoReadyCount > 0 ? `${stageTwoReadyCount}/${stageTwoMonth} 已上传` : "尚未上传文件"}
                    </div>
                  </div>

                  <label
                    className={`dropZone homeStageTwoDropZone ${draggingKey === "stage-two-bulk" ? "active" : ""} ${stageTwoReadyCount > 0 ? "ready" : ""}`}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDraggingKey("stage-two-bulk");
                    }}
                    onDragLeave={() => setDraggingKey(null)}
                    onDrop={onStageTwoDrop}
                  >
                    <input type="file" accept={STAGE_TWO_MONTHLY_ACCEPT} multiple onChange={onPickStageTwo} />
                    <span className="dropHint">一次拖入或选择多个月份的部门决算，系统会按文件名识别月份，并自动替换重复月份。</span>
                    <span className="pickBtn">批量选择文件</span>
                  </label>

                  <p className="homeStageTwoHint">{stageTwoHint}</p>
                </div>

                <div className="homeStageTwoBoard">
                  {STAGE_TWO_MONTH_COLUMNS.map((group) => {
                    const items = group.months
                      .filter((month) => month <= stageTwoMonth && Boolean(stageTwoFiles[month]))
                      .map((month) => ({ month, file: stageTwoFiles[month]! }));

                    return (
                      <section key={group.label} className="homeStageTwoColumn">
                        <div className="homeStageTwoColumnHead">
                          <strong>{group.label}</strong>
                          {items.length > 0 ? (
                            <button
                              type="button"
                              className="homeStageTwoClearBtn"
                              onClick={() => clearStageTwoGroup(group.months)}
                            >
                              清空
                            </button>
                          ) : null}
                        </div>
                        <div className="homeStageTwoFileStack">
                          {items.length > 0 ? (
                            items.map(({ month, file }) => (
                              <article key={month} className="homeStageTwoFileItem" title={file.name}>
                                <span className="homeStageTwoFileMonth">{monthLabel(month)}</span>
                                <strong className="homeStageTwoFileName">{middleEllipsis(file.name, 30)}</strong>
                                <button
                                  type="button"
                                  className="homeStageTwoFileClose"
                                  aria-label={`移除${monthLabel(month)}文件`}
                                  onClick={() => removeStageTwoMonthFile(month)}
                                >
                                  ×
                                </button>
                              </article>
                            ))
                          ) : (
                            <div className="homeStageTwoEmpty">暂无文件</div>
                          )}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="homeRailAction">
              <div className="homeHistoryActionStack">
                <button type="button" className="homeLaunchBtn" onClick={launchStageTwo} disabled={launchingStage !== null}>
                  <span>{stageTwoAlreadyParsed ? "进入第二阶段" : "开始解析"}</span>
                  <ArrowIcon direction="right" double />
                </button>
                <button type="button" className="homeHistoryBtn" onClick={() => setHistoryKind("stage2")}>
                  加载历史记录
                </button>
                <button type="button" className="homeHistoryBtn primaryHistory" onClick={() => setHistoryKind("dashboard")}>
                  历史管理看板
                </button>
              </div>
            </div>
          </div>
        </article>

        <article className={`panel homeOpenStage homeBudgetStage ${launchingStage === "budget" || launchingStage === "rolling" ? "isLaunching" : ""}`}>
          <div className="homeOpenStageHead">
            <div className="homeStageCopy">
              <span className="homeStageNo">03</span>
              <div>
                <h2>第三阶段 · 年度预算编制与滚动预测</h2>
              </div>
            </div>
          </div>

          <div className="homeStageFlow homeBudgetFlow">
            <div className="homeStageContent">
              <div className="homeBudgetCards" aria-label="预算功能入口">
                <section className="homeBudgetCard">
                  <span>预算底稿</span>
                  <strong>收入、成本、人力、费用、利润</strong>
                </section>
                <section className="homeBudgetCard">
                  <span>滚动预测</span>
                  <strong>预算版本与已决算月份联动</strong>
                </section>
                <section className="homeBudgetCard">
                  <span>历史版本</span>
                  <strong>草稿、定稿和预测结果留痕</strong>
                </section>
              </div>
            </div>

            <div className="homeRailAction homeBudgetActionRail">
              <div className="homeBudgetActionGrid">
                <button type="button" className="homeLaunchBtn homeBudgetBigBtn" onClick={launchBudget} disabled={launchingStage !== null}>
                  <span>进入预算编制</span>
                  <ArrowIcon direction="right" />
                </button>
                <div className="homeBudgetMinorStack">
                  <button type="button" className="homeHistoryBtn homeBudgetMinorBtn" onClick={launchBudgetHistory} disabled={launchingStage !== null}>
                    加载预算历史
                  </button>
                  <button type="button" className="homeHistoryBtn primaryHistory homeBudgetMinorBtn" onClick={launchRollingBudget} disabled={launchingStage !== null}>
                    滚动预测
                  </button>
                </div>
              </div>
            </div>
          </div>
        </article>
      </section>

      <WorkbenchAppearanceSettings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        font={font}
        onThemeChange={setTheme}
        onFontChange={setFont}
      />
      <UsageGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
      {historyKind ? (
        <HistoryModal
          open={Boolean(historyKind)}
          kind={historyKind}
          onClose={() => setHistoryKind(null)}
          onLoadFiles={(record, files) => {
            if (record.kind === "stage1") applyStageOneHistory(record, files);
            if (record.kind === "stage2") applyStageTwoHistory(record, files);
          }}
          onOpenDashboard={openDashboardHistory}
        />
      ) : null}
    </WorkbenchFrame>
  );
}
