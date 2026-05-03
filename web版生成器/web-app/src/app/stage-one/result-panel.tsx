"use client";

import {
  PayrollHeadcountSummary,
  RevenuePanel,
  RevenueTotalCheck,
  ResultState,
  StageOneText,
  U8ControlCheck,
  ValidationRow
} from "./types";

type Props = {
  text: StageOneText;
  status: ResultState;
  parsingLabel: string;
  canExport: boolean;
  onExport: () => void;
  revenuePanels: RevenuePanel[];
  revenueTotal: RevenueTotalCheck;
  revenueCardPublishTotal: number;
  revenueCardCostTotal: number;
  u8Control: U8ControlCheck;
  payrollHeadcount: PayrollHeadcountSummary;
  payrollStatus: "pass" | "warn" | "pending";
  tableRows: ValidationRow[];
  fmtNum: (value: number) => string;
  fmtHeadcount: (value: number) => string;
  fmtCell: (value: string) => string;
  statusHeadline: (kind: "revenue" | "u8", statusValue: "pass" | "warn" | "pending") => string;
  payrollHeadline: (statusValue: "pass" | "warn" | "pending") => string;
  companyStatusMark: (statusValue: "pass" | "warn" | "pending") => string;
  onRevenueDetail: () => void;
  onU8Detail: () => void;
};

export function StageOneResultPanel({
  text,
  status,
  parsingLabel,
  canExport,
  onExport,
  revenuePanels,
  revenueTotal,
  revenueCardPublishTotal,
  revenueCardCostTotal,
  u8Control,
  payrollHeadcount,
  payrollStatus,
  tableRows,
  fmtNum,
  fmtHeadcount,
  fmtCell,
  statusHeadline,
  payrollHeadline,
  companyStatusMark,
  onRevenueDetail,
  onU8Detail
}: Props) {
  const isParsing = status.type === "loading";
  const pendingValue = isParsing ? <span className="loadingValue">{parsingLabel}</span> : text.pending;
  const parseDisplayNumber = (value: string) => {
    const trimmed = value.trim();
    const isParenthesized = trimmed.startsWith("(") && trimmed.endsWith(")");
    const numericValue = Number(trimmed.replace(/[(),]/g, ""));
    if (!Number.isFinite(numericValue)) return NaN;
    return isParenthesized ? -numericValue : numericValue;
  };
  const evidenceText = (values: number[]) => {
    const finiteValues = values.filter(Number.isFinite);
    if (finiteValues.length === 0) return "";
    const totalDiff = finiteValues.reduce((sum, value) => sum + Math.abs(value), 0);
    return `${text.diff} ${fmtNum(totalDiff)}`;
  };
  const renderEvidence = (statusValue: "pass" | "warn" | "pending", value: string) =>
    statusValue === "pending" || !value ? null : <span className={`checkEvidence ${statusValue}`}>{value}</span>;
  const revenueEvidence = evidenceText([revenueTotal.diffPublish, revenueTotal.diffCost]);
  const u8Evidence = evidenceText([u8Control.diffControlVsMapped, u8Control.diffMappedVsTarget]);
  const payrollEvidence = evidenceText(tableRows.map((row) => parseDisplayNumber(row.diff)));
  const renderNumber = (value: number, forceParsing = false) => {
    if (isParsing && (forceParsing || !Number.isFinite(value))) {
      return <span className="loadingValue">{parsingLabel}</span>;
    }
    return fmtNum(value);
  };
  const renderCell = (value: string) => {
    if (isParsing && value === text.pending) {
      return <span className="loadingValue">{parsingLabel}</span>;
    }
    return fmtCell(value);
  };
  const renderHeadcountBadge = () => {
    const hasHeadcount = Number.isFinite(payrollHeadcount.total);
    return (
      <span className={`headcountBadge ${hasHeadcount ? "ready" : "pending"}`}>
        <span>{text.payrollHeadcountTotal}</span>
        <strong>{hasHeadcount ? `${fmtHeadcount(payrollHeadcount.total)} ${text.headcountUnit}` : pendingValue}</strong>
      </span>
    );
  };
  const renderStatus = (statusValue: "pass" | "warn" | "pending") => {
    const mark = companyStatusMark(statusValue);
    const label = statusValue === "pass" ? text.pass : statusValue === "warn" ? text.warn : text.pending;
    return mark ? (
      <span className={`companyMark ${statusValue}`} title={label} aria-label={label}>
        {mark}
      </span>
    ) : (
      <span className="statusPendingText">{label}</span>
    );
  };

  return (
    <section className="rightPane">
      <div className="panel resultPanel">
        <div className="resultHead">
          <div>
            <h2>{text.rightTitle}</h2>
            {text.rightDesc ? <p className="panelDesc">{text.rightDesc}</p> : null}
          </div>
          <div className="resultActions">
            <button type="button" className="exportBtn" onClick={onExport} disabled={!canExport} title={!canExport ? text.exportDisabled : text.exportBtn}>
              {text.exportBtn}
            </button>
          </div>
        </div>

        <div className={`statusLine ${status.type}`}>
          <strong>{text.statusTitle}</strong>
          <span>{status.message}</span>
        </div>

        <div className="checkTableWrap">
          <div className="revenueWrap">
            <div className="u8CheckHead">
              <h3>{text.revenueTitle}</h3>
              <div className="headlineActions">
                <span className={`checkHeadline ${revenueTotal.status}`}>{statusHeadline("revenue", revenueTotal.status)}</span>
                {renderEvidence(revenueTotal.status, revenueEvidence)}
                <button type="button" className="detailTrigger" onClick={onRevenueDetail}>
                  {text.detailLink}
                </button>
              </div>
            </div>
            <div className="revenueGrid">
              {revenuePanels.map((item) => (
                <article key={item.name} className="bizCard">
                  <h4>{item.name}</h4>
                  <div className="bizRow inline">
                    <span>{text.publishAmount}</span>
                    <strong>{renderNumber(item.sourcePublish)}</strong>
                  </div>
                  <div className="bizRow inline">
                    <span>{text.totalCost}</span>
                    <strong>{renderNumber(item.sourceCost)}</strong>
                  </div>
                </article>
              ))}

              <article className={`bizCard totalCard ${revenueTotal.status}`}>
                <div className="totalCardHead">
                  <h4>{text.bizPublishTotal}</h4>
                </div>
                <div className="bizGroup compact">
                  <div className="bizRow inline">
                    <span>{text.totalIncome}</span>
                    <strong>{renderNumber(revenueCardPublishTotal, true)}</strong>
                  </div>
                  <div className="bizRow inline">
                    <span>{text.totalCostLabel}</span>
                    <strong>{renderNumber(revenueCardCostTotal, true)}</strong>
                  </div>
                </div>
              </article>
            </div>
          </div>

          <div className={`u8CheckWrap ${u8Control.status}`}>
            <div className="u8CheckHead">
              <h3>{text.u8Title}</h3>
              <div className="headlineActions">
                <span className={`checkHeadline ${u8Control.status}`}>{statusHeadline("u8", u8Control.status)}</span>
                {renderEvidence(u8Control.status, u8Evidence)}
                <button type="button" className="detailTrigger" onClick={onU8Detail}>
                  {text.detailLink}
                </button>
              </div>
            </div>
            <div className="u8FiveGrid">
              <article className="bizCard">
                <h4>{text.u8OperatingPick}</h4>
                <div className="bizRow inline">
                  <span>{text.sourceData}</span>
                  <strong>{renderNumber(u8Control.operatingPickTotal)}</strong>
                </div>
              </article>
              <article className="bizCard">
                <h4>{text.u8OperatingNonPick}</h4>
                <div className="bizRow inline">
                  <span>{text.sourceData}</span>
                  <strong>{renderNumber(u8Control.operatingNonPickTotal)}</strong>
                </div>
              </article>
              <article className="bizCard">
                <h4>{text.u8NonOperatingPick}</h4>
                <div className="bizRow inline">
                  <span>{text.sourceData}</span>
                  <strong>{renderNumber(u8Control.nonOperatingPickTotal)}</strong>
                </div>
              </article>
              <article className="bizCard">
                <h4>{text.u8NonOperatingNonPick}</h4>
                <div className="bizRow inline">
                  <span>{text.sourceData}</span>
                  <strong>{renderNumber(u8Control.nonOperatingNonPickTotal)}</strong>
                </div>
              </article>
              <article className={`bizCard totalCard ${u8Control.status}`}>
                <div className="totalCardHead compactHead">
                  <h4>{text.u8ExpenseTotal}</h4>
                </div>
                <div className="bizRow inline totalInline">
                  <span>{text.u8ExpenseTotal}</span>
                  <strong>{renderNumber(u8Control.bucketTotal)}</strong>
                </div>
              </article>
            </div>
            <details className="u8DetailBox">
              <summary>{text.detailToggle}</summary>
              <table className="checkTable compactTable">
                <thead>
                  <tr>
                    <th>{text.company}</th>
                    <th>{text.u8OperatingPick}</th>
                    <th>{text.u8OperatingNonPick}</th>
                    <th>{text.u8NonOperatingPick}</th>
                    <th>{text.u8NonOperatingNonPick}</th>
                    <th>{text.u8BucketTotal}</th>
                    <th>{text.controlTotal}</th>
                    <th>{text.diff}</th>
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
                        <td className="num">{renderNumber(item.operatingPick)}</td>
                        <td className="num">{renderNumber(item.operatingNonPick)}</td>
                        <td className="num">{renderNumber(item.nonOperatingPick)}</td>
                        <td className="num">{renderNumber(item.nonOperatingNonPick)}</td>
                        <td className="num">{renderNumber(item.totalCheck)}</td>
                        <td className="num">{renderNumber(item.controlTotal)}</td>
                        <td className="num">{renderNumber(item.diff)}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td>{pendingValue}</td>
                      <td className="num">{pendingValue}</td>
                      <td className="num">{pendingValue}</td>
                      <td className="num">{pendingValue}</td>
                      <td className="num">{pendingValue}</td>
                      <td className="num">{pendingValue}</td>
                      <td className="num">{pendingValue}</td>
                      <td className="num">{pendingValue}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </details>
          </div>

          <div className="u8CheckHead">
            <h3>{text.laborTitle}</h3>
            <div className="headlineActions">
              {renderHeadcountBadge()}
              <span className={`checkHeadline ${payrollStatus}`}>{payrollHeadline(payrollStatus)}</span>
              {renderEvidence(payrollStatus, payrollEvidence)}
            </div>
          </div>

          <table className="checkTable">
            <thead>
              <tr>
                <th>{text.metric}</th>
                <th>{text.source}</th>
                <th>{text.target}</th>
                <th>{text.diff}</th>
                <th className="statusHead">{text.state}</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row) => (
                <tr key={row.metric}>
                  <td>{row.metric}</td>
                  <td className="num">{renderCell(row.source)}</td>
                  <td className="num">{renderCell(row.target)}</td>
                  <td className="num">{renderCell(row.diff)}</td>
                  <td className="statusCell">{renderStatus(row.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
