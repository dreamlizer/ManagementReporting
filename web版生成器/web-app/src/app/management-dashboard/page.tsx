"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";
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
  return value.toLocaleString("zh-CN", {
    maximumFractionDigits: value % 1 === 0 ? 0 : 1
  });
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
  tone = "neutral"
}: {
  value: string;
  unit?: string;
  tone?: "neutral" | "positive" | "negative";
}) {
  return (
    <div className={`dashKpiNumber ${tone}`}>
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

function TrendChart({ points }: { points: TrendPoint[] }) {
  const width = 720;
  const height = 280;
  const pad = { left: 44, right: 24, top: 24, bottom: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxValue = Math.max(
    1,
    ...points.flatMap((point) => [point.publishAmount, point.grossProfit])
  );
  const minValue = Math.min(0, ...points.map((point) => point.profit));
  const valueSpan = Math.max(1, maxValue - minValue);
  const step = points.length > 1 ? plotW / points.length : plotW;
  const barW = Math.min(34, Math.max(20, step * 0.24));
  const barGap = Math.max(7, barW * 0.26);
  const xAt = (index: number) => pad.left + step * index + step / 2;
  const yFor = (value: number) => pad.top + ((maxValue - value) / valueSpan) * plotH;
  const zeroY = yFor(0);
  const linePoints = points.map((point, index) => `${xAt(index)},${yFor(point.profit)}`).join(" ");

  return (
    <svg className="trendChart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="月度发布额和净利润趋势">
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
            <rect x={x - barGap / 2 - barW} y={publishY} width={barW} height={publishH} rx="5" className="publishBar" />
            <rect x={x + barGap / 2} y={grossY} width={barW} height={grossH} rx="5" className="grossBar" />
            <text x={x} y={height - 22} textAnchor="middle" className="chartLabel">
              {point.month}月
            </text>
          </g>
        );
      })}
      {points.length > 1 ? <polyline points={linePoints} className="profitLine" /> : null}
      {points.map((point, index) => {
        const x = xAt(index);
        const y = yFor(point.profit);
        return (
          <g key={`${point.month}-profit`}>
            <text x={x} y={Math.max(14, y - 12)} textAnchor="middle" className="profitPointValue">
              {fmtWan(point.profit)}
            </text>
            <circle cx={x} cy={y} r="4.5" className="profitDot" />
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

function WaterfallChart({ items }: { items: WaterfallItem[] }) {
  if (items.length === 0) {
    return <div className="waterfallEmpty">暂无可拆解数据</div>;
  }

  const width = 760;
  const height = 330;
  const pad = { left: 44, right: 24, top: 28, bottom: 62 };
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
  const barW = Math.min(66, Math.max(38, step * 0.55));
  const xAt = (index: number) => pad.left + step * index + step / 2;
  const yFor = (value: number) => pad.top + ((maxValue - value) / valueSpan) * plotH;
  const zeroY = yFor(0);

  return (
    <svg className="waterfallChart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="利润拆解瀑布图">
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
        const valueY = bar.value >= 0 ? y - 8 : y + h + 18;
        const resultTone = bar.kind === "result" ? (bar.value < 0 ? "negativeResult" : "positiveResult") : "";
        const displayName = bar.kind === "result" ? (bar.value < 0 ? "净亏损" : "净利润") : bar.name;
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
            <text x={xAt(bar.index)} y={height - 26} textAnchor="middle" className="waterfallLabel">
              {displayName}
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
              <em>万元发布额</em>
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

function DashboardContent({ data }: { data: DashboardData }) {
  const periodLabel = data.months.length > 0 ? `1~${Math.max(...data.months)}月` : "当前期间";
  const periodTitle = data.months.length > 0 ? `${data.year}年${periodLabel}` : `${data.year}年`;
  const headcount = data.headcount;
  return (
    <div className="dashboardContent">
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
            <KpiNumber value={fmtCount(headcount?.formal ?? null)} unit="人" />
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
          <TrendChart points={data.trend} />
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
          <WaterfallChart items={data.waterfall} />
        </section>
      </div>

      <ComparisonStrip data={data} />
    </div>
  );
}

export default function ManagementDashboardPage() {
  const router = useTransitionRouter();
  const { theme, setTheme, font, setFont } = useWorkbenchAppearance();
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

  return (
    <WorkbenchFrame
      theme={theme}
      font={font}
      lang="zh-CN"
      title={
        <span className="dashboardFrameTitle">
          <span>管理看板</span>
          <em>{headerPeriod}</em>
        </span>
      }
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
      <section className={`dashboardPage ${status}`}>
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

        {status === "ok" && data ? <DashboardContent data={data} /> : null}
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
