"use client";

import type { BudgetHistorySnapshot } from "../_lib/budget-history";

type Props = {
  open: boolean;
  title: string;
  eyebrow: string;
  emptyText: string;
  versions: BudgetHistorySnapshot[];
  selectLabel?: string;
  onClose: () => void;
  onSelect: (snapshot: BudgetHistorySnapshot) => void;
};

function formatTime(value: string | undefined) {
  if (!value) return "未记录时间";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function formatWan(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return "--";
  const text = Math.abs(value).toLocaleString("zh-CN", { maximumFractionDigits: 0 });
  return value < 0 ? `(${text})` : text;
}

function versionTitle(snapshot: BudgetHistorySnapshot) {
  if (snapshot.title) return snapshot.title;
  return snapshot.kind === "draft" ? "最近预算草稿" : "定稿预算";
}

function versionTag(snapshot: BudgetHistorySnapshot) {
  return snapshot.kind === "draft" ? "预算草稿" : "定稿预算";
}

export function BudgetHistoryModal({ open, title, eyebrow, emptyText, versions, selectLabel = "加载预算", onClose, onSelect }: Props) {
  if (!open) return null;

  return (
    <div className="modalScrim historyScrim" onClick={onClose}>
      <div className="historyModal budgetHistoryModal" onClick={(event) => event.stopPropagation()}>
        <header className="historyModalHead">
          <div>
            <span>{eyebrow}</span>
            <h3>{title}</h3>
          </div>
          <button type="button" className="modalClose settingsClose" onClick={onClose}>
            关闭
          </button>
        </header>

        <div className="historyModalBody">
          {versions.length === 0 ? (
            <div className="historyEmpty">{emptyText}</div>
          ) : (
            <div className="historyRecordList">
              {versions.map((snapshot) => {
                const time = snapshot.finalizedAt ?? snapshot.savedAt;
                return (
                  <article key={snapshot.id ?? `${snapshot.kind}-${time}`} className="historyRecordCard budgetHistoryRecordCard">
                    <div className="historyRecordMain">
                      <div className="historyRecordTop">
                        <span className="historyStageTag">{versionTag(snapshot)}</span>
                        <strong>{versionTitle(snapshot)}</strong>
                      </div>
                      <div className="historyRecordMeta">
                        <span>{formatTime(time)}</span>
                        <span>{snapshot.kind === "draft" ? "自动保存" : "手动定稿"}</span>
                      </div>
                      <div className="historyMetricStrip">
                        <span>
                          发布额 <b>{formatWan(snapshot.summary?.revenue)}</b>
                        </span>
                        <span>
                          毛利 <b>{formatWan(snapshot.summary?.margin)}</b>
                        </span>
                        <span className={snapshot.summary?.profit !== undefined && snapshot.summary.profit < 0 ? "negative" : "positive"}>
                          净利润 <b>{formatWan(snapshot.summary?.profit)}</b>
                        </span>
                      </div>
                    </div>

                    <div className="historyRecordActions">
                      <button type="button" className="historyLoadBtn" onClick={() => onSelect(snapshot)}>
                        {selectLabel}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
