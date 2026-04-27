import type { DetailModalKind, RevenuePanel, RevenueTotalCheck, StageOneText, U8ControlCheck } from "./types";

type StageOneDetailModalProps = {
  modalKind: DetailModalKind;
  text: StageOneText;
  revenuePanels: RevenuePanel[];
  revenueTotal: RevenueTotalCheck;
  u8Control: U8ControlCheck;
  fmtNum: (value: number) => string;
  statusHeadline: (kind: "revenue" | "u8", statusValue: "pass" | "warn" | "pending") => string;
  onClose: () => void;
};

export function StageOneDetailModal({
  modalKind,
  text,
  revenuePanels,
  revenueTotal,
  u8Control,
  fmtNum,
  statusHeadline,
  onClose
}: StageOneDetailModalProps) {
  if (!modalKind) return null;
  const u8DetailRows = [
    {
      label: text.u8OperatingPick,
      source: u8Control.operatingPickTotal,
      target: u8Control.targetOperatingPickTotal,
      diff: u8Control.diffOperatingPick
    },
    {
      label: text.u8OperatingNonPick,
      source: u8Control.operatingNonPickTotal,
      target: u8Control.targetOperatingNonPickTotal,
      diff: u8Control.diffOperatingNonPick
    },
    {
      label: text.u8NonOperatingPick,
      source: u8Control.nonOperatingPickTotal,
      target: u8Control.targetNonOperatingPickTotal,
      diff: u8Control.diffNonOperatingPick
    },
    {
      label: text.u8NonOperatingNonPick,
      source: u8Control.nonOperatingNonPickTotal,
      target: u8Control.targetNonOperatingNonPickTotal,
      diff: u8Control.diffNonOperatingNonPick
    }
  ];

  return (
    <div className="modalScrim" onClick={onClose}>
      <div className="detailModal" onClick={(e) => e.stopPropagation()}>
        <div className="detailModalHead">
          <div>
            <h3>{modalKind === "revenue" ? text.detailTitleRevenue : text.detailTitleU8}</h3>
            <p>{modalKind === "revenue" ? statusHeadline("revenue", revenueTotal.status) : statusHeadline("u8", u8Control.status)}</p>
          </div>
          <button type="button" className="modalClose" onClick={onClose}>
            {text.modalClose}
          </button>
        </div>

        {modalKind === "revenue" ? (
          <div className="detailModalBody">
            <div className="detailTableWrap">
              <table className="checkTable detailTable">
                <thead>
                  <tr>
                    <th>{text.company}</th>
                    <th>{text.detailSourceTotal}</th>
                    <th>{text.detailTargetTotal}</th>
                    <th>{text.detailDifference}</th>
                  </tr>
                </thead>
                <tbody>
                  {revenuePanels.map((item) => (
                    <tr key={`${item.name}-publish`}>
                      <td>{`${item.name}-${text.publishAmount}`}</td>
                      <td className="num">{fmtNum(item.sourcePublish)}</td>
                      <td className="num">{fmtNum(item.targetPublish)}</td>
                      <td className="num">{fmtNum(item.targetPublish - item.sourcePublish)}</td>
                    </tr>
                  ))}
                  <tr className="detailSummaryRow">
                    <td>{text.totalIncome}</td>
                    <td className="num">{fmtNum(revenueTotal.sourcePublish)}</td>
                    <td className="num">{fmtNum(revenueTotal.targetPublish)}</td>
                    <td className="num">{fmtNum(revenueTotal.diffPublish)}</td>
                  </tr>
                  {revenuePanels.map((item) => (
                    <tr key={`${item.name}-cost`}>
                      <td>{`${item.name}-${text.totalCost}`}</td>
                      <td className="num">{fmtNum(item.sourceCost)}</td>
                      <td className="num">{fmtNum(item.targetCost)}</td>
                      <td className="num">{fmtNum(item.targetCost - item.sourceCost)}</td>
                    </tr>
                  ))}
                  <tr className="detailSummaryRow">
                    <td>{text.totalCostLabel}</td>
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
                <span>{text.controlTotal}</span>
                <strong>{fmtNum(u8Control.sourceControlTotal)}</strong>
              </article>
              <article className="detailKeyCard">
                <span>{text.mappedTotal}</span>
                <strong>{fmtNum(u8Control.sourceMappedTotal)}</strong>
              </article>
              <article className="detailKeyCard">
                <span>{text.targetTotal}</span>
                <strong>{fmtNum(u8Control.targetWrittenTotal)}</strong>
              </article>
              <article className="detailKeyCard">
                <span>{text.u8BucketTotal}</span>
                <strong>{fmtNum(u8Control.bucketTotal)}</strong>
              </article>
            </div>
            <div className="detailTableWrap">
              <table className="checkTable detailTable">
                <thead>
                  <tr>
                    <th>{text.metric}</th>
                    <th>{text.detailSourceTotal}</th>
                    <th>{text.detailTargetTotal}</th>
                    <th>{text.detailDifference}</th>
                  </tr>
                </thead>
                <tbody>
                  {u8DetailRows.map((row) => (
                    <tr key={row.label}>
                      <td>{row.label}</td>
                      <td className="num">{fmtNum(row.source)}</td>
                      <td className="num">{fmtNum(row.target)}</td>
                      <td className="num">{fmtNum(row.diff)}</td>
                    </tr>
                  ))}
                  <tr className="detailSummaryRow">
                    <td>{text.u8BucketTotal}</td>
                    <td className="num">{fmtNum(u8Control.bucketTotal)}</td>
                    <td className="num">{fmtNum(u8Control.targetBucketTotal)}</td>
                    <td className="num">{fmtNum(u8Control.diffBucketTotal)}</td>
                  </tr>
                  <tr className="detailSummaryRow">
                    <td>{text.mappedTargetDiff}</td>
                    <td className="num">{fmtNum(u8Control.sourceMappedTotal)}</td>
                    <td className="num">{fmtNum(u8Control.targetWrittenTotal)}</td>
                    <td className="num">{fmtNum(u8Control.diffMappedVsTarget)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
