"use client";

import { useEffect, useMemo, useState } from "react";
import { ExportPayload, MonthCheck, OverviewCard, QuarterMonth, ResultState, SheetCheck } from "./types";

type MonthGroup = {
  month: QuarterMonth;
  check: MonthCheck;
  rows: SheetCheck[];
};

type Props = {
  year: string;
  status: ResultState;
  exportPayload: ExportPayload | null;
  canExportResult: boolean;
  canExportAccumulated: boolean;
  overviewCards: OverviewCard[];
  monthGroups: MonthGroup[];
  fmtNum: (value: number) => string;
  numberClass: (value: number) => string;
  statusMark: (status: MonthCheck["status"] | SheetCheck["status"]) => string;
  rowClassName: (targetSheet: string) => string;
  canOpenDashboard: boolean;
  onOpenDashboard: () => void;
  onExportAccumulated: () => void;
  onExport: () => void;
};

function MonthAuditSection({
  year,
  month,
  check,
  rows,
  expanded,
  onToggle,
  fmtNum,
  numberClass,
  statusMark,
  rowClassName
}: {
  year: string;
  month: QuarterMonth;
  check: MonthCheck;
  rows: SheetCheck[];
  expanded: boolean;
  onToggle: () => void;
  fmtNum: (value: number) => string;
  numberClass: (value: number) => string;
  statusMark: (status: MonthCheck["status"] | SheetCheck["status"]) => string;
  rowClassName: (targetSheet: string) => string;
}) {
  const title = `${year}年${month}月部门决算明细表核对`;

  return (
    <section className={`monthAuditSection ${expanded ? "open" : ""} ${check.status}`}>
      <button type="button" className="monthAuditToggle" onClick={onToggle}>
        <span className="monthAuditTitle">{title}</span>
        <span className="monthAuditMeta">
          <span className={`statusMark monthAuditMark ${check.status}`} aria-hidden="true">
            {statusMark(check.status)}
          </span>
          <i className={`disclosureChevron ${expanded ? "open" : ""}`} aria-hidden="true" />
        </span>
      </button>

      {expanded ? (
        <div className="monthAuditBody">
          <div className="focusHeroMetrics monthAuditMetrics">
            <article className="focusMetricTile">
              <span>部门项</span>
              <strong>{check.sheetCount || "—"}</strong>
              <small>本月映射范围</small>
            </article>
            <article className="focusMetricTile">
              <span>写入单元格</span>
              <strong>{check.copiedCells ? check.copiedCells.toLocaleString("zh-CN") : "—"}</strong>
              <small>本次实际落表</small>
            </article>
            <article className="focusMetricTile">
              <span>公式保留格</span>
              <strong>{check.formulaCells ? check.formulaCells.toLocaleString("zh-CN") : "—"}</strong>
              <small>模板公式未覆盖</small>
            </article>
            <article className="focusMetricTile">
              <span>写入差异</span>
              <strong>{check.mismatches}</strong>
              <small>当前写入过程校验</small>
            </article>
          </div>

          <div className="checkTableWrap processTableWrap compactProcessTable">
            <table className="checkTable">
              <thead>
                <tr>
                  <th>部门项</th>
                  <th>来源列</th>
                  <th>来源说明</th>
                  <th>写入列</th>
                  <th>发布额</th>
                  <th>毛利</th>
                  <th>人力成本小计</th>
                  <th>运营费用合计</th>
                  <th>利润</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {rows.length > 0 ? (
                  rows.map((item) => (
                    <tr key={`${item.month}-${item.targetSheet}`} className={rowClassName(item.targetSheet)}>
                      <td className="companyCell">{item.targetSheet}</td>
                      <td>{item.sourceCol}</td>
                      <td className="companyCell">{item.sourceLabel}</td>
                      <td>{item.targetCol}</td>
                      <td className={numberClass(item.publishAmount)}>{fmtNum(item.publishAmount)}</td>
                      <td className={numberClass(item.grossProfit)}>{fmtNum(item.grossProfit)}</td>
                      <td className={numberClass(item.laborCostSubtotal)}>{fmtNum(item.laborCostSubtotal)}</td>
                      <td className={numberClass(item.operatingExpenseTotal)}>{fmtNum(item.operatingExpenseTotal)}</td>
                      <td className={numberClass(item.profit)}>{fmtNum(item.profit)}</td>
                      <td>
                        <span className={`statusMark ${item.status}`}>{statusMark(item.status)}</span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={10} className="emptyProcessCell">
                      运行后会在这里列出 {month} 月各个部门项的映射结果与关键指标。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function StageTwoResultPanel({
  year,
  status,
  exportPayload,
  canExportResult,
  canExportAccumulated,
  overviewCards,
  monthGroups,
  fmtNum,
  numberClass,
  statusMark,
  rowClassName,
  canOpenDashboard,
  onOpenDashboard,
  onExportAccumulated,
  onExport
}: Props) {
  const initialExpanded = useMemo(
    () =>
      Object.fromEntries(monthGroups.map((group) => [String(group.month), false])) as Record<string, boolean>,
    [monthGroups]
  );
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>(initialExpanded);

  useEffect(() => {
    setExpandedMap(initialExpanded);
  }, [initialExpanded]);

  const orderedGroups = [...monthGroups].sort((left, right) => right.month - left.month);

  return (
    <section className="rightPane">
      <div className="panel resultPanel">
        <div className="resultHead">
          <div className="resultTitleWithDashboard">
            <h2>核验与摘要</h2>
            <button
              type="button"
              className="dashboardPillBtn dashboardEntryBtn"
              onClick={onOpenDashboard}
              disabled={!canOpenDashboard}
              aria-label="打开管理看板"
              title="管理看板"
            >
              管理看板
            </button>
          </div>

          <div className="resultActions">
            <button type="button" className="exportBtn" onClick={onExportAccumulated} disabled={!canExportAccumulated}>
              导出累计决算表
            </button>
            <button type="button" className="exportBtn" onClick={onExport} disabled={!canExportResult || !exportPayload}>
              导出部门分月汇总表
            </button>
          </div>
        </div>

        <div className={`statusLine ${status.type}`}>
          <strong>执行状态：</strong>
          <span>{status.message}</span>
        </div>

        <div className="overviewMetricGrid">
          {overviewCards.map((card) => (
            <article
              key={card.label}
              className={`overviewMetricCard ${card.tone} ${card.empty ? "empty" : "ready"}`}
            >
              <span>{card.label}</span>
              <strong>{card.value}</strong>
              <small>{card.hint}</small>
            </article>
          ))}
        </div>

        <div className="monthAuditStack">
          {orderedGroups.map((group) => (
            <MonthAuditSection
              key={group.month}
              year={year}
              month={group.month}
              check={group.check}
              rows={group.rows}
              expanded={Boolean(expandedMap[String(group.month)])}
              onToggle={() =>
                setExpandedMap((prev) => ({
                  ...prev,
                  [String(group.month)]: !prev[String(group.month)]
                }))
              }
              fmtNum={fmtNum}
              numberClass={numberClass}
              statusMark={statusMark}
              rowClassName={rowClassName}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
