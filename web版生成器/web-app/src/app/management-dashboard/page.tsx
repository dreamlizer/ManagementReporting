"use client";

import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { ArrowIcon } from "../_components/arrow-icon";
import { HomeIcon } from "../_components/home-icon";
import { WorkbenchAppearanceSettings, useWorkbenchAppearance } from "../_components/workbench-appearance";
import { WorkbenchFrame } from "../_components/workbench-frame";
import { ALL_MONTHS, type MonthNumber } from "../_lib/months";
import { peekStageTwoDraft, stageTwoDraftSignature, stashStageTwoDraft } from "../_lib/staged-files";
import { useTransitionRouter } from "../_lib/view-transitions";

type NullableNumber = number | null;

type MetricBundle = {
  publishAmount: number;
  grossProfit: number;
  grossMargin: NullableNumber;
  laborCost: number;
  operatingExpense: number;
  profit: number;
  profitMargin: NullableNumber;
};

type TrendPoint = MetricBundle & {
  month: number;
};

type DepartmentRow = MetricBundle & {
  name: string;
};

type PieSegment = {
  name: string;
  value: number;
  share: number;
};

type ProfitRankItem = {
  name: string;
  profit: number;
  publishAmount: number;
  profitMargin: NullableNumber;
};

type WaterfallItem = {
  name: string;
  value: number;
  kind: "start" | "subtotal" | "expense" | "gain" | "result";
};

type ExecutiveRow = MetricBundle & {
  name: string;
  kind: "business" | "support" | "subtotal" | "total";
};

type HeadcountSummary = {
  latestMonth: number | null;
  currentTotal: NullableNumber;
  periodAverage: NullableNumber;
  formal: NullableNumber;
  intern: NullableNumber;
  outsourced: NullableNumber;
  allocated: NullableNumber;
};

type DashboardData = {
  generatedAt: string;
  year: number;
  months: number[];
  unit: string;
  overview: MetricBundle;
  headcount?: HeadcountSummary;
  trend: TrendPoint[];
  departments: DepartmentRow[];
  executiveRows: ExecutiveRow[];
  pieSegments: PieSegment[];
  profitRank: {
    top: ProfitRankItem[];
    bottom: ProfitRankItem[];
  };
  waterfall: WaterfallItem[];
  comparisons: {
    priorYear: {
      publishAmount: NullableNumber;
      operatingProfit: NullableNumber;
      netProfit: NullableNumber;
      publishChange: NullableNumber;
      publishChangeRate: NullableNumber;
      profitChange: NullableNumber;
      profitChangeRate: NullableNumber;
    };
    budget: {
      publishBudget: NullableNumber;
      publishCompletion: NullableNumber;
      profitBudget: NullableNumber;
      profitCompletion: NullableNumber;
    };
  };
  insights: string[];
  notes: string[];
};

type DashboardRouteParams = {
  historyId: string | null;
  routeYear: string | null;
  routeMonth: number;
};

type DashboardPreviewMode = "desktop" | "mobile";

type SaveFileWritable = {
  write: (data: Blob) => Promise<void> | void;
  close: () => Promise<void> | void;
};

type SaveFileHandle = {
  createWritable: () => Promise<SaveFileWritable>;
};

type WindowWithSavePicker = Window & {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: Array<{
      description: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<SaveFileHandle>;
};

const CHART_COLORS = [
  "var(--chart-publish)",
  "var(--chart-gross)",
  "var(--warn)",
  "color-mix(in srgb, var(--brand) 56%, var(--err) 44%)",
  "var(--err)",
  "color-mix(in srgb, var(--ok) 70%, var(--brand) 30%)",
  "color-mix(in srgb, var(--brand) 58%, var(--sub) 42%)",
  "color-mix(in srgb, var(--sub) 76%, var(--line) 24%)"
];

function fmtWan(value: NullableNumber, digits = 0) {
  if (value === null || !Number.isFinite(value)) return "--";
  if (Math.abs(value) < 0.005) return "-";
  const text = Math.abs(value).toLocaleString("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
  return value < 0 ? `(${text})` : text;
}

function fmtPct(value: NullableNumber) {
  if (value === null || !Number.isFinite(value)) return "--";
  return `${(value * 100).toFixed(0)}%`;
}

function fmtCount(value: NullableNumber) {
  if (value === null || !Number.isFinite(value)) return "--";
  return Math.round(value).toLocaleString("zh-CN", {
    maximumFractionDigits: 0
  });
}

function fmtDashboardGeneratedAt(value: string) {
  const normalized = value.replace(/\.(\d{3})\d+/, ".$1");
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value.slice(0, 16).replace("T", " ");
  return date
    .toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    })
    .replaceAll("/", "-");
}

function toneFor(value: NullableNumber, goodWhenPositive = true) {
  if (value === null || Math.abs(value) < 0.005) return "neutral";
  const positive = value > 0;
  return positive === goodWhenPositive ? "positive" : "negative";
}

function metricToneClass(value: NullableNumber, goodWhenPositive = true) {
  return `dashTone-${toneFor(value, goodWhenPositive)}`;
}

function profitSeriesLabel(points: TrendPoint[]) {
  const hasProfit = points.some((point) => point.profit > 0);
  const hasLoss = points.some((point) => point.profit < 0);
  if (hasProfit && hasLoss) return "净利润/(亏损)";
  if (hasLoss) return "净亏损";
  return "净利润";
}

function waterfallDisplayName(item: WaterfallItem) {
  if (item.kind !== "result") return item.name;
  return item.value < 0 ? "净亏损" : "净利润";
}

function waterfallLabelLines(label: string, compact: boolean) {
  if (!compact) return [label];
  const compactLabels: Record<string, string[]> = {
    销售成本: ["销售", "成本"],
    销售毛利: ["销售", "毛利"],
    人力成本: ["人力", "成本"],
    其他运营费用: ["其他", "运营", "费用"],
    其他收支: ["其他", "收支"]
  };
  return compactLabels[label] ?? [label];
}

function waterfallCompactLabel(label: string) {
  return label.replace("其他运营费用", "运营费用");
}

function buildFormData(year: string, month: MonthNumber, files: Partial<Record<MonthNumber, File>>) {
  const formData = new FormData();
  formData.append("year", year);
  formData.append("month", String(month));
  for (const item of ALL_MONTHS.filter((candidate) => candidate <= month)) {
    const file = files[item];
    if (file) formData.append(`month${item}`, file);
  }
  return formData;
}

function waitForPaint() {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

function sanitizeFileName(value: string) {
  return value.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, "");
}

function getDashboardExportBackground() {
  const shell = document.querySelector(".appShell");
  const styles = shell ? getComputedStyle(shell) : getComputedStyle(document.documentElement);
  return styles.getPropertyValue("--bg1").trim() || "#f5efe7";
}

function isAbortError(error: unknown) {
  return (error instanceof DOMException || error instanceof Error) && error.name === "AbortError";
}

async function saveBlobAsJpeg(blob: Blob, fileName: string) {
  const picker = (window as WindowWithSavePicker).showSaveFilePicker;

  if (picker) {
    const handle = await picker({
      suggestedName: fileName,
      types: [
        {
          description: "JPEG 图片",
          accept: {
            "image/jpeg": [".jpg", ".jpeg"]
          }
        }
      ]
    });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function canvasToJpegBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        reject(new Error("图片生成失败。"));
      },
      "image/jpeg",
      0.94
    );
  });
}

function srgbComponentToByte(value: string) {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed)) return 0;
  const normalized = value.endsWith("%") ? parsed / 100 : parsed;
  return Math.max(0, Math.min(255, Math.round(normalized * 255)));
}

function normalizeExportColor(value: string) {
  const match = value.match(/^color\(srgb\s+([^\)]+)\)$/i);
  if (!match) return value;

  const parts = match[1].replace(/\s*\/\s*/, " / ").split(/\s+/).filter(Boolean);
  const [red, green, blue] = parts;
  const slashIndex = parts.indexOf("/");
  const alpha = slashIndex >= 0 ? Number.parseFloat(parts[slashIndex + 1]) : 1;
  const rgb = [red, green, blue].map(srgbComponentToByte);
  if (Number.isFinite(alpha) && alpha < 1) {
    return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, alpha))})`;
  }
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function resolveExportPaint(value: string, scope: HTMLElement) {
  if (!value || value.startsWith("url(")) return value;
  if (!value.includes("var(") && !value.includes("color-mix(")) return normalizeExportColor(value);

  const probe = document.createElement("span");
  probe.style.color = value;
  scope.appendChild(probe);
  const resolved = getComputedStyle(probe).color.trim();
  probe.remove();
  return normalizeExportColor(resolved || value);
}

function inlineSvgPaintForExport(root: HTMLElement) {
  const exportStyles: Array<{
    attr: string;
    css: string;
    paint?: boolean;
  }> = [
    { attr: "fill", css: "fill", paint: true },
    { attr: "stroke", css: "stroke", paint: true },
    { attr: "stroke-width", css: "stroke-width" },
    { attr: "stroke-linecap", css: "stroke-linecap" },
    { attr: "stroke-linejoin", css: "stroke-linejoin" },
    { attr: "stroke-dasharray", css: "stroke-dasharray" },
    { attr: "opacity", css: "opacity" }
  ];
  const changes: Array<{
    element: SVGElement;
    attr: string;
    value: string | null;
  }> = [];

  root.querySelectorAll<SVGElement>("svg *").forEach((element) => {
    const styles = getComputedStyle(element);
    exportStyles.forEach(({ attr, css, paint }) => {
      const rawValue = styles.getPropertyValue(css).trim();
      const value = paint ? resolveExportPaint(rawValue, root) : rawValue;
      if (!value || value === "rgba(0, 0, 0, 0)") return;
      changes.push({
        element,
        attr,
        value: element.getAttribute(attr)
      });
      element.setAttribute(attr, value);
    });
  });

  return () => {
    changes.forEach(({ element, attr, value }) => {
      if (value === null) {
        element.removeAttribute(attr);
        return;
      }
      element.setAttribute(attr, value);
    });
  };
}

function MetricCard({
  label,
  value,
  sub,
  tone = "neutral"
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "neutral" | "positive" | "negative";
}) {
  return (
    <article className={`dashMetricCard ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{sub}</small>
    </article>
  );
}

function ComparisonCard({
  label,
  primaryValue,
  primarySub,
  primaryTone = "neutral",
  secondaryValue,
  secondarySub,
  secondaryTone = "neutral"
}: {
  label: string;
  primaryValue: string;
  primarySub: string;
  primaryTone?: "neutral" | "positive" | "negative";
  secondaryValue?: string;
  secondarySub?: string;
  secondaryTone?: "neutral" | "positive" | "negative";
}) {
  const renderValue = (value: string) => {
    const unitMatch = value.match(/^(.+?)\s*(万元)$/);
    if (!unitMatch) return <strong>{value}</strong>;
    return (
      <strong className="comparisonValueWithUnit">
        {unitMatch[1]}
        <em>{unitMatch[2]}</em>
      </strong>
    );
  };

  return (
    <article className="dashMetricCard comparisonMetricCard">
      <span>{label}</span>
      <div className={secondaryValue ? "comparisonMetricPair" : "comparisonMetricSolo"}>
        <div className={`comparisonMetricValue ${primaryTone}`}>
          {renderValue(primaryValue)}
          <small>{primarySub}</small>
        </div>
        {secondaryValue ? (
          <div className={`comparisonMetricValue ${secondaryTone}`}>
            {renderValue(secondaryValue)}
            <small>{secondarySub}</small>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function KpiNumber({
  value,
  unit,
  tone = "neutral",
  className = ""
}: {
  value: string;
  unit?: string;
  tone?: "neutral" | "positive" | "negative";
  className?: string;
}) {
  return (
    <div className={`dashKpiNumber ${tone} ${className}`.trim()}>
      <div>
        <strong>{value}</strong>
        {unit ? <em>{unit}</em> : null}
      </div>
    </div>
  );
}

function KpiCard({
  title,
  tone = "neutral",
  children
}: {
  title: string;
  tone?: "neutral" | "positive" | "negative";
  children: ReactNode;
}) {
  return (
    <article className={`dashMetricCard dashKpiCard ${tone}`}>
      <span>{title}</span>
      <div className="dashKpiBody">{children}</div>
    </article>
  );
}

function TrendChart({ points, compact = false }: { points: TrendPoint[]; compact?: boolean }) {
  const width = compact ? 372 : 720;
  const denseCompact = compact && points.length >= 10;
  const height = compact ? 238 : 280;
  const pad = denseCompact
    ? { left: 24, right: 10, top: 22, bottom: 34 }
    : compact
      ? { left: 30, right: 14, top: 22, bottom: 38 }
      : { left: 44, right: 24, top: 24, bottom: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxValue = Math.max(
    1,
    ...points.flatMap((point) => [point.publishAmount, point.grossProfit])
  );
  const minValue = Math.min(0, ...points.map((point) => point.profit));
  const valueSpan = Math.max(1, maxValue - minValue);
  const step = points.length > 1 ? plotW / points.length : plotW;
  const barW = Math.min(denseCompact ? 8 : compact ? 16 : 34, Math.max(denseCompact ? 5.5 : compact ? 7 : 20, step * (denseCompact ? 0.2 : compact ? 0.18 : 0.24)));
  const barGap = Math.max(denseCompact ? 2.2 : compact ? 3 : 7, barW * (denseCompact ? 0.42 : 0.26));
  const barRadius = denseCompact ? 3 : 5;
  const dotRadius = denseCompact ? 3.4 : 4.5;
  const labelY = denseCompact ? height - 14 : height - 18;
  const xAt = (index: number) => pad.left + step * index + step / 2;
  const yFor = (value: number) => pad.top + ((maxValue - value) / valueSpan) * plotH;
  const zeroY = yFor(0);
  const linePoints = points.map((point, index) => `${xAt(index)},${yFor(point.profit)}`).join(" ");
  const latestIndex = points.length - 1;

  return (
    <svg className={`trendChart ${compact ? "compact" : ""} ${denseCompact ? "dense" : ""}`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="月度发布额和净利润趋势">
      <line x1={pad.left} y1={zeroY} x2={width - pad.right} y2={zeroY} className="chartAxis" />
      {[0.25, 0.5, 0.75, 1].map((tick) => {
        const y = pad.top + plotH - tick * plotH;
        return <line key={tick} x1={pad.left} y1={y} x2={width - pad.right} y2={y} className="chartGrid" />;
      })}
      {points.map((point, index) => {
        const x = xAt(index);
        const publishY = yFor(Math.max(0, point.publishAmount));
        const grossY = yFor(Math.max(0, point.grossProfit));
        const publishH = zeroY - publishY;
        const grossH = zeroY - grossY;
        return (
          <g key={point.month}>
            <rect x={x - barGap / 2 - barW} y={publishY} width={barW} height={publishH} rx={barRadius} className="publishBar" />
            <rect x={x + barGap / 2} y={grossY} width={barW} height={grossH} rx={barRadius} className="grossBar" />
            {!compact || points.length <= 6 || index === 0 || index === latestIndex || point.month % 3 === 0 ? (
              <text x={x} y={labelY} textAnchor="middle" className="chartLabel">
                {point.month}月
              </text>
            ) : null}
          </g>
        );
      })}
      {points.length > 1 ? <polyline points={linePoints} className="profitLine" /> : null}
      {points.map((point, index) => {
        const x = xAt(index);
        const y = yFor(point.profit);
        const showValue = !compact || index === latestIndex;
        return (
          <g key={`${point.month}-profit`}>
            {showValue ? (
              <text x={x} y={Math.max(14, y - 12)} textAnchor="middle" className="profitPointValue">
                {fmtWan(point.profit)}
              </text>
            ) : null}
            <circle cx={x} cy={y} r={dotRadius} className="profitDot" />
          </g>
        );
      })}
    </svg>
  );
}

function DonutChart({ segments }: { segments: PieSegment[] }) {
  const radius = 82;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="donutLayout">
      <svg className="donutChart" viewBox="0 0 210 210" role="img" aria-label="收入构成">
        <circle cx="105" cy="105" r={radius} className="donutBase" />
        {segments.map((segment, index) => {
          const dash = segment.share * circumference;
          const currentOffset = offset;
          offset += dash;
          return (
            <circle
              key={segment.name}
              cx="105"
              cy="105"
              r={radius}
              className="donutSegment"
              transform="rotate(-90 105 105)"
              stroke={CHART_COLORS[index % CHART_COLORS.length]}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-currentOffset}
            />
          );
        })}
        <text x="105" y="99" textAnchor="middle" className="donutCenterLabel">
          收入
        </text>
        <text x="105" y="122" textAnchor="middle" className="donutCenterValue">
          构成
        </text>
      </svg>
      <div className="donutLegend">
        {segments.map((segment, index) => (
          <div className="donutLegendItem" key={segment.name}>
            <i style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} />
            <span>{segment.name}</span>
            <strong>{fmtPct(segment.share)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function WaterfallChart({ items, compact = false }: { items: WaterfallItem[]; compact?: boolean }) {
  if (items.length === 0) {
    return <div className="waterfallEmpty">暂无可拆解数据</div>;
  }

  const width = compact ? 372 : 760;
  const height = compact ? 300 : 330;
  const pad = compact ? { left: 20, right: 14, top: 24, bottom: 72 } : { left: 44, right: 24, top: 28, bottom: 62 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  let running = 0;
  const bars = items.map((item, index) => {
    let start = 0;
    let end = item.value;
    if (item.kind === "start") {
      running = item.value;
    } else if (item.kind === "subtotal" || item.kind === "result") {
      start = 0;
      end = item.kind === "subtotal" ? running : item.value;
    } else {
      start = running;
      end = running + item.value;
      running = end;
    }
    return { ...item, index, start, end };
  });
  const scaleValues = bars.flatMap((item) => [item.start, item.end, 0]);
  const maxValue = Math.max(...scaleValues);
  const minValue = Math.min(...scaleValues);
  const valueSpan = Math.max(1, maxValue - minValue);
  const step = plotW / Math.max(1, bars.length);
  const barW = Math.min(compact ? 30 : 66, Math.max(compact ? 16 : 38, step * (compact ? 0.42 : 0.55)));
  const xAt = (index: number) => pad.left + step * index + step / 2;
  const yFor = (value: number) => pad.top + ((maxValue - value) / valueSpan) * plotH;
  const zeroY = yFor(0);

  return (
    <svg className={`waterfallChart ${compact ? "compact" : ""}`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="利润拆解瀑布图">
      <defs>
        <pattern id="waterfallExpensePattern" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <rect width="10" height="10" className="waterfallPatternExpenseBase" />
          <rect width="4" height="10" className="waterfallPatternExpenseStripe" />
        </pattern>
        <pattern id="waterfallGainPattern" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <rect width="10" height="10" className="waterfallPatternGainBase" />
          <rect width="4" height="10" className="waterfallPatternGainStripe" />
        </pattern>
      </defs>
      {[0.25, 0.5, 0.75, 1].map((tick) => {
        const y = pad.top + plotH - tick * plotH;
        return <line key={tick} x1={pad.left} y1={y} x2={width - pad.right} y2={y} className="chartGrid" />;
      })}
      <line x1={pad.left} y1={zeroY} x2={width - pad.right} y2={zeroY} className="waterfallZeroLine" />
      {bars.slice(0, -1).map((bar, index) => {
        const currentX = xAt(index) + barW / 2;
        const nextX = xAt(index + 1) - barW / 2;
        const y = yFor(bar.end);
        return <line key={`${bar.name}-connector`} x1={currentX} y1={y} x2={nextX} y2={y} className="waterfallConnector" />;
      })}
      {bars.map((bar) => {
        const x = xAt(bar.index) - barW / 2;
        const topValue = Math.max(bar.start, bar.end);
        const bottomValue = Math.min(bar.start, bar.end);
        const y = yFor(topValue);
        const h = Math.max(3, yFor(bottomValue) - y);
        const labelY = compact ? height - (bar.index % 2 === 0 ? 34 : 16) : height - 26;
        const rawValueY = bar.value >= 0 ? y - 8 : y + h + 18;
        const valueY = compact && bar.value < 0 ? Math.min(rawValueY, height - 52) : rawValueY;
        const resultTone = bar.kind === "result" ? (bar.value < 0 ? "negativeResult" : "positiveResult") : "";
        const displayName = waterfallDisplayName(bar);
        const labelLines = compact ? [waterfallCompactLabel(displayName)] : waterfallLabelLines(displayName, compact);
        return (
          <g key={bar.name}>
            <rect x={x} y={y} width={barW} height={h} rx="6" className={`waterfallBar ${bar.kind} ${resultTone}`} />
            <text
              x={xAt(bar.index)}
              y={valueY}
              textAnchor="middle"
              className={`waterfallValue ${bar.value < 0 ? "negative" : ""}`}
            >
              {fmtWan(bar.value)}
            </text>
            <text x={xAt(bar.index)} y={labelY} textAnchor="middle" className="waterfallLabel">
              {labelLines.map((line, lineIndex) => (
                <tspan key={line} x={xAt(bar.index)} dy={lineIndex === 0 ? 0 : compact ? 12 : 0}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function ComparisonStrip({ data }: { data: DashboardData }) {
  const { budget, priorYear } = data.comparisons;
  const reportMonth = data.months.length > 0 ? Math.max(...data.months) : 0;
  const timeProgress = reportMonth > 0 ? reportMonth / 12 : null;
  return (
    <section className="dashPanel comparisonPanel">
      <div className="dashSectionHead">
        <h2>预算与同比</h2>
      </div>
      <div className="comparisonGrid">
        <ComparisonCard
          label="预算发布额完成率"
          primaryValue={fmtPct(budget.publishCompletion)}
          primarySub={budget.publishBudget === null ? "预算口径待补齐" : `预算 ${fmtWan(budget.publishBudget)} 万元`}
          primaryTone={toneFor(budget.publishCompletion, true)}
          secondaryValue={fmtPct(timeProgress)}
          secondarySub="时间进度"
        />
        <ComparisonCard
          label="预算利润完成率"
          primaryValue={fmtPct(budget.profitCompletion)}
          primarySub="完成率"
          primaryTone={toneFor(budget.profitCompletion, true)}
          secondaryValue={budget.profitBudget === null ? "--" : `${fmtWan(budget.profitBudget)} 万元`}
          secondarySub="利润预算"
        />
        <ComparisonCard
          label="发布额同比变化"
          primaryValue={fmtWan(priorYear.publishChange)}
          primarySub={`变动率 ${fmtPct(priorYear.publishChangeRate)}`}
          primaryTone={toneFor(priorYear.publishChange, true)}
          secondaryValue={`${fmtWan(priorYear.publishAmount)} 万元`}
          secondarySub="上年同期发布额"
        />
        <ComparisonCard
          label="净利润同比变化"
          primaryValue={fmtWan(priorYear.profitChange)}
          primarySub={`变动率 ${fmtPct(priorYear.profitChangeRate)}`}
          primaryTone={toneFor(priorYear.profitChange, true)}
          secondaryValue={`${fmtWan(priorYear.netProfit)} 万元`}
          secondarySub="上年同期净利润"
        />
      </div>
    </section>
  );
}

function ExecutiveHighlights({ rows }: { rows: DepartmentRow[] }) {
  const featuredRows = rows
    .filter((row) => row.publishAmount > 0)
    .sort((a, b) => b.publishAmount - a.publishAmount)
    .slice(0, 4);
  const maxPublish = Math.max(1, ...featuredRows.map((row) => row.publishAmount));

  return (
    <section className="dashPanel executiveFocusPanel">
      <div className="dashSectionHead">
        <h2>重点部门表现</h2>
      </div>
      <div className="departmentFocusGrid">
        {featuredRows.map((row, index) => (
          <article className="departmentFocusCard" key={row.name}>
            <div className="departmentFocusTop">
              <span>{String(index + 1).padStart(2, "0")}</span>
              <h3>{row.name}</h3>
            </div>
            <div className="departmentFocusMain">
              <strong>{fmtWan(row.publishAmount)}</strong>
              <em>万元</em>
            </div>
            <div className="departmentFocusTrack">
              <i style={{ width: `${(row.publishAmount / maxPublish) * 100}%` }} />
            </div>
            <div className="departmentFocusStats">
              <span>
                <i>毛利</i>
                <b>{fmtWan(row.grossProfit)}</b>
              </span>
              <span>
                <i>毛利率</i>
                <b>{fmtPct(row.grossMargin)}</b>
              </span>
              <span>
                <i>净利润</i>
                <b className={metricToneClass(row.profit)}>{fmtWan(row.profit)}</b>
              </span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function DashboardContent({
  data,
  previewMode,
  captureRef
}: {
  data: DashboardData;
  previewMode: DashboardPreviewMode;
  captureRef: RefObject<HTMLDivElement | null>;
}) {
  const periodLabel = data.months.length > 0 ? `1~${Math.max(...data.months)}月` : "当前期间";
  const periodTitle = data.months.length > 0 ? `${data.year}年${periodLabel}` : `${data.year}年`;
  const headcount = data.headcount;
  const isMobilePreview = previewMode === "mobile";
  return (
    <div className="dashboardContent" ref={captureRef}>
      <div className="dashboardMobileHeader">
        <span>管理看板</span>
        <div className="dashboardMobileTitleRow">
          <strong>{periodTitle}</strong>
          <em>单位：{data.unit || "万元"}</em>
        </div>
      </div>

      <section className="dashMetricGrid">
        <KpiCard title={`${periodTitle}累计发布额`}>
          <KpiNumber value={fmtWan(data.overview.publishAmount)} unit="万元" />
        </KpiCard>
        <KpiCard title="销售毛利" tone="positive">
          <div className="dashKpiPair">
            <KpiNumber value={fmtWan(data.overview.grossProfit)} unit="万元" tone="positive" />
            <KpiNumber value={fmtPct(data.overview.grossMargin)} tone="positive" />
          </div>
        </KpiCard>
        <KpiCard title="人力成本">
          <div className="dashKpiPair">
            <KpiNumber value={fmtWan(data.overview.laborCost)} unit="万元" />
            <KpiNumber value={fmtCount(headcount?.formal ?? null)} unit="人" className="count" />
          </div>
        </KpiCard>
        <KpiCard title={data.overview.profit >= 0 ? "净利润" : "净亏损"} tone={toneFor(data.overview.profit, true)}>
          <div className="dashKpiPair">
            <KpiNumber value={fmtWan(data.overview.profit)} unit="万元" tone={toneFor(data.overview.profit, true)} />
            <KpiNumber value={fmtPct(data.overview.profitMargin)} tone={toneFor(data.overview.profitMargin, true)} />
          </div>
        </KpiCard>
      </section>

      <div className="dashboardGrid">
        <section className="dashPanel trendPanel">
          <div className="dashSectionHead">
            <h2>月度走势</h2>
            <div className="chartLegendInline">
              <span className="legendPublish">发布额</span>
              <span className="legendGross">销售毛利</span>
              <span className="legendProfit">{profitSeriesLabel(data.trend)}</span>
            </div>
          </div>
          <TrendChart points={data.trend} compact={isMobilePreview} />
        </section>

        <section className="dashPanel piePanel">
          <div className="dashSectionHead">
            <h2>收入构成</h2>
          </div>
          <DonutChart segments={data.pieSegments} />
        </section>
      </div>

      <div className="dashboardGrid dashboardGridTight">
        <ExecutiveHighlights rows={data.departments} />

        <section className="dashPanel">
          <div className="dashSectionHead">
            <h2>利润拆解</h2>
          </div>
          <WaterfallChart items={data.waterfall} compact={isMobilePreview} />
        </section>
      </div>

      <ComparisonStrip data={data} />
    </div>
  );
}

export default function ManagementDashboardPage() {
  const router = useTransitionRouter();
  const { theme, setTheme, font, setFont, appearanceReady } = useWorkbenchAppearance();
  const draft = useMemo(() => (typeof window === "undefined" ? null : peekStageTwoDraft()), []);
  const [routeParams, setRouteParams] = useState<DashboardRouteParams | null>(null);
  const historyId = routeParams?.historyId ?? null;
  const routeYear = routeParams?.routeYear ?? null;
  const routeMonth = routeParams?.routeMonth ?? Number.NaN;
  const [year] = useState(routeYear || draft?.year || String(new Date().getFullYear()));
  const [month] = useState<MonthNumber>((ALL_MONTHS.includes(routeMonth as MonthNumber) ? routeMonth : draft?.month || 3) as MonthNumber);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leavingHome, setLeavingHome] = useState(false);
  const [leavingPrevious, setLeavingPrevious] = useState(false);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [message, setMessage] = useState("正在打开管理看板，请稍候...");
  const [data, setData] = useState<DashboardData | null>(null);
  const [previewMode, setPreviewMode] = useState<DashboardPreviewMode>("desktop");
  const [savingImage, setSavingImage] = useState(false);
  const dashboardCaptureRef = useRef<HTMLDivElement | null>(null);
  const headerMonths = data?.months?.length ? data.months : [month];
  const headerYear = data?.year ? String(data.year) : year;
  const headerEndMonth = Math.max(...headerMonths);
  const headerPeriod = headerEndMonth > 1 ? `${headerYear}年1~${headerEndMonth}月` : `${headerYear}年${headerEndMonth}月`;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setRouteParams({
      historyId: params.get("historyId"),
      routeYear: params.get("year"),
      routeMonth: Number(params.get("month"))
    });
  }, []);

  useEffect(() => {
    if (!routeParams) return;

    if (historyId) {
      setStatus("loading");
      setMessage("正在打开历史管理看板快照...");
      fetch(`/api/history/dashboard?id=${encodeURIComponent(historyId)}`, { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as { error?: string } | null;
            throw new Error(payload?.error ?? "历史管理看板读取失败。");
          }
          return response.json() as Promise<{ dashboard: DashboardData }>;
        })
        .then((payload) => {
          setData(payload.dashboard);
          setStatus("ok");
          setMessage("历史管理看板已打开。");
        })
        .catch((error) => {
          setStatus("error");
          setMessage(error instanceof Error ? error.message : "历史管理看板读取失败。");
        });
      return;
    }

    setStatus("loading");
    setMessage("正在生成管理看板，请稍候...");
    if (!draft) {
      setStatus("error");
      setMessage("没有找到第二阶段上传文件。请先回到第二阶段解析后，再打开管理看板。");
      return;
    }

    stashStageTwoDraft(draft);
    const formData = buildFormData(draft.year, draft.month, draft.files);
    fetch("/api/management-dashboard", { method: "POST", body: formData })
      .then(async (response) => {
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as { error?: string } | null;
          throw new Error(payload?.error ?? "管理看板生成失败。");
        }
        return response.json() as Promise<DashboardData & { historyRecord?: { id?: string; title?: string } }>;
      })
      .then((payload) => {
        setData(payload);
        setStatus("ok");
        setMessage("管理看板已生成。");
        const historyRecordId = payload.historyRecord?.id;
        if (draft?.parsed && historyRecordId) {
          stashStageTwoDraft({
            year: draft.year,
            month: draft.month,
            files: draft.files,
            parsed: {
              ...draft.parsed,
              signature: stageTwoDraftSignature(draft),
              parsedAt: new Date().toISOString(),
              dashboardStatus: "ready",
              dashboardHistoryId: historyRecordId
            }
          });
        }
      })
      .catch((error) => {
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "管理看板生成失败。");
      });
  }, [draft, historyId, routeParams]);

  function keepDraft() {
    if (draft) stashStageTwoDraft({ year: draft.year, month: draft.month, files: draft.files });
  }

  function backToWorkbench() {
    if (leavingHome) return;
    keepDraft();
    setLeavingHome(true);
    router.push("/");
  }

  function backToPrevious() {
    if (leavingPrevious) return;
    keepDraft();
    setLeavingPrevious(true);
    router.push(`/dept-by-month?year=${encodeURIComponent(year)}&month=${month}`);
  }

  async function saveDashboardImage() {
    const node = dashboardCaptureRef.current;
    if (!node || !data || savingImage) return;

    setSavingImage(true);
    try {
      await document.fonts?.ready;
      await waitForPaint();

      const rect = node.getBoundingClientRect();
      const exportArea = Math.max(1, rect.width * rect.height);
      const targetRatio = previewMode === "mobile" ? 2 : 1.5;
      const maxPixels = 24_000_000;
      const pixelRatio = Math.max(1, Math.min(targetRatio, Math.sqrt(maxPixels / exportArea)));
      const { toCanvas } = await import("html-to-image");
      const restoreSvgPaint = inlineSvgPaintForExport(node);
      let blob: Blob;
      try {
        const canvas = await toCanvas(node, {
          pixelRatio,
          cacheBust: true,
          backgroundColor: getDashboardExportBackground()
        });
        blob = await canvasToJpegBlob(canvas);
      } finally {
        restoreSvgPaint();
      }
      const suffix = previewMode === "mobile" ? "手机预览" : "电脑预览";
      await saveBlobAsJpeg(blob, sanitizeFileName(`管理看板-${headerPeriod}-${suffix}.jpg`));
    } catch (error) {
      if (!isAbortError(error)) {
        console.error(error);
        window.alert("图片保存失败，请稍后重试。");
      }
    } finally {
      setSavingImage(false);
    }
  }

  const previewToggle = (
    <div className="dashboardTitleTools">
      <button type="button" className="dashboardSaveImageBtn" onClick={saveDashboardImage} disabled={status !== "ok" || !data || savingImage}>
        {savingImage ? "生成图片中" : "另存图片"}
      </button>
      <div className="dashboardPreviewToggle" role="group" aria-label="看板预览模式">
        <button
          type="button"
          className={`dashboardPreviewBtn ${previewMode === "desktop" ? "active" : ""}`}
          aria-pressed={previewMode === "desktop"}
          onClick={() => setPreviewMode("desktop")}
        >
          电脑预览
        </button>
        <button
          type="button"
          className={`dashboardPreviewBtn ${previewMode === "mobile" ? "active" : ""}`}
          aria-pressed={previewMode === "mobile"}
          onClick={() => setPreviewMode("mobile")}
        >
          手机预览
        </button>
      </div>
    </div>
  );

  return (
    <WorkbenchFrame
      theme={theme}
      font={font}
      lang="zh-CN"
      appearanceReady={appearanceReady}
      title={
        <span className="dashboardFrameTitle">
          <span>管理看板</span>
          <em>{headerPeriod}</em>
        </span>
      }
      titleActions={previewToggle}
      headerClassName="processTopCard"
      topLeading={
        <button type="button" className="settingsBtn subtleLinkBtn homeNavBtn" onClick={backToWorkbench} disabled={leavingHome}>
          <HomeIcon />
          <span>回主工作台</span>
        </button>
      }
      topActions={
        <>
          <button type="button" className="settingsBtn subtleLinkBtn backBtn" onClick={backToPrevious} disabled={leavingPrevious}>
            <ArrowIcon direction="left" />
            <span>回上一界面</span>
          </button>
          <button type="button" className="settingsBtn" onClick={() => setSettingsOpen(true)} aria-label="打开设置">
            <span className="settingsIcon">⚙</span>
            <span>设置</span>
          </button>
        </>
      }
    >
      <section className={`dashboardPage ${status} ${previewMode === "mobile" ? "dashboardPagePreviewMobile" : "dashboardPagePreviewDesktop"}`}>
        {status === "loading" ? (
          <div className="dashStateCard">
            <strong>正在生成</strong>
            <span>{message}</span>
          </div>
        ) : null}

        {status === "error" ? (
          <div className="dashStateCard error">
            <strong>无法生成管理看板</strong>
            <span>{message}</span>
          </div>
        ) : null}

        {status === "ok" && data ? <DashboardContent data={data} previewMode={previewMode} captureRef={dashboardCaptureRef} /> : null}
      </section>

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
