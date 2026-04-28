"use client";

import { useEffect, useMemo, useState } from "react";
import {
  archiveHistoryRecord,
  deleteHistoryRecord,
  formatHistoryWan,
  HistoryKind,
  HistoryRecord,
  HistoryScope,
  listHistoryRecords,
  loadHistoryRecordFiles,
  restoreHistoryRecord
} from "../_lib/history-client";

type Props = {
  open: boolean;
  kind: HistoryKind;
  onClose: () => void;
  onLoadFiles?: (record: HistoryRecord, files: Record<string, File>) => void;
  onOpenDashboard?: (record: HistoryRecord) => void;
};

const KIND_COPY: Record<
  HistoryKind,
  {
    title: string;
    eyebrow: string;
    emptyActive: string;
    emptyArchived: string;
    action: string;
  }
> = {
  stage1: {
    title: "第一阶段历史记录",
    eyebrow: "恢复曾经通过解析的三份源文件",
    emptyActive: "还没有保存过第一阶段历史。完整解析成功后，会自动出现在这里。",
    emptyArchived: "还没有归档的第一阶段历史。",
    action: "加载文件"
  },
  stage2: {
    title: "第二阶段历史记录",
    eyebrow: "恢复曾经通过解析的多月部门决算文件",
    emptyActive: "还没有保存过第二阶段历史。生成部门分月汇总表成功后，会自动出现在这里。",
    emptyArchived: "还没有归档的第二阶段历史。",
    action: "加载文件"
  },
  dashboard: {
    title: "历史管理看板",
    eyebrow: "打开曾经生成过的管理看板",
    emptyActive: "还没有保存过管理看板。生成管理看板成功后，会自动出现在这里。",
    emptyArchived: "还没有归档的管理看板。",
    action: "打开看板"
  }
};

const SCOPE_TABS: Array<{ scope: Extract<HistoryScope, "active" | "archived">; label: string }> = [
  { scope: "active", label: "当前记录" },
  { scope: "archived", label: "已归档" }
];

function fileSizeText(size: number) {
  if (!Number.isFinite(size) || size <= 0) return "";
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
}

function recordMeta(record: HistoryRecord) {
  if (record.kind === "stage1") return `${record.files.length}/3 个源文件`;
  if (record.kind === "stage2") return `${record.files.length} 个月度文件`;
  return "已生成看板";
}

function stageLabel(kind: HistoryKind) {
  if (kind === "stage1") return "阶段一";
  if (kind === "stage2") return "阶段二";
  return "看板";
}

function HistoryRecordCard({
  record,
  scope,
  busy,
  onLoad,
  onArchive,
  onRestore,
  onPermanentDelete
}: {
  record: HistoryRecord;
  scope: Extract<HistoryScope, "active" | "archived">;
  busy: boolean;
  onLoad: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onPermanentDelete: () => void;
}) {
  const actionText = busy ? "处理中..." : KIND_COPY[record.kind].action;

  return (
    <article className="historyRecordCard">
      <div className="historyRecordMain">
        <div className="historyRecordTop">
          <span className="historyStageTag">{stageLabel(record.kind)}</span>
          <strong>{record.title}</strong>
        </div>
        <div className="historyRecordMeta">
          <span>{record.savedAtLabel}</span>
          {record.archivedAtLabel ? <span>归档于 {record.archivedAtLabel}</span> : null}
          <span>{recordMeta(record)}</span>
          <span title={record.folderPath}>{record.folderPath}</span>
        </div>
        {record.kind === "dashboard" ? (
          <div className="historyMetricStrip">
            <span>
              发布额 <b>{formatHistoryWan(record.dashboard?.publishAmount)}</b>
            </span>
            <span>
              毛利 <b>{formatHistoryWan(record.dashboard?.grossProfit)}</b>
            </span>
            <span className={record.dashboard?.profit !== undefined && record.dashboard.profit < 0 ? "negative" : "positive"}>
              净利润 <b>{formatHistoryWan(record.dashboard?.profit)}</b>
            </span>
          </div>
        ) : (
          <div className="historyFilePills">
            {record.files.slice(0, 8).map((file) => (
              <span key={file.key} title={file.originalName}>
                {file.month ? `${String(file.month).padStart(2, "0")}月` : file.label}
                <em>{fileSizeText(file.size)}</em>
              </span>
            ))}
            {record.files.length > 8 ? <span>+{record.files.length - 8}</span> : null}
          </div>
        )}
      </div>

      <div className="historyRecordActions">
        <button type="button" className="historyLoadBtn" onClick={onLoad} disabled={busy}>
          {actionText}
        </button>
        {scope === "active" ? (
          <button type="button" className="historyArchiveBtn" onClick={onArchive} disabled={busy}>
            归档
          </button>
        ) : (
          <>
            <button type="button" className="historyRestoreBtn" onClick={onRestore} disabled={busy}>
              恢复
            </button>
            <button type="button" className="historyDangerBtn" onClick={onPermanentDelete} disabled={busy}>
              彻底删除
            </button>
          </>
        )}
      </div>
    </article>
  );
}

export function HistoryModal({ open, kind, onClose, onLoadFiles, onOpenDashboard }: Props) {
  const copy = KIND_COPY[kind];
  const [scope, setScope] = useState<Extract<HistoryScope, "active" | "archived">>("active");
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const grouped = useMemo(() => records, [records]);

  useEffect(() => {
    if (open) setScope("active");
  }, [kind, open]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError("");
    listHistoryRecords(kind, scope)
      .then(setRecords)
      .catch((err) => setError(err instanceof Error ? err.message : "历史记录读取失败。请稍后重试。"))
      .finally(() => setLoading(false));
  }, [kind, open, scope]);

  if (!open) return null;

  async function handleLoad(record: HistoryRecord) {
    if (record.kind === "dashboard") {
      onOpenDashboard?.(record);
      return;
    }

    if (!onLoadFiles) return;
    setBusyId(record.id);
    setError("");
    try {
      const files = await loadHistoryRecordFiles(record);
      onLoadFiles(record, files);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "历史文件加载失败。请稍后重试。");
    } finally {
      setBusyId(null);
    }
  }

  async function handleArchive(record: HistoryRecord) {
    const confirmed = window.confirm(`确定归档“${record.title}”吗？归档后不会出现在当前列表，文件仍会保留，可以在“已归档”里恢复。`);
    if (!confirmed) return;

    setBusyId(record.id);
    setError("");
    try {
      await archiveHistoryRecord(kind, record.id);
      setRecords((prev) => prev.filter((item) => item.id !== record.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "历史记录归档失败。请稍后重试。");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestore(record: HistoryRecord) {
    setBusyId(record.id);
    setError("");
    try {
      await restoreHistoryRecord(kind, record.id);
      setRecords((prev) => prev.filter((item) => item.id !== record.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "历史记录恢复失败。请稍后重试。");
    } finally {
      setBusyId(null);
    }
  }

  async function handlePermanentDelete(record: HistoryRecord) {
    const confirmed = window.confirm(`确定彻底删除“${record.title}”吗？这会移除对应历史文件，删除后无法恢复，但不会影响当前页面已加载的文件。`);
    if (!confirmed) return;

    setBusyId(record.id);
    setError("");
    try {
      await deleteHistoryRecord(kind, record.id);
      setRecords((prev) => prev.filter((item) => item.id !== record.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "历史记录彻底删除失败。请稍后重试。");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="modalScrim historyScrim" onClick={onClose}>
      <div className="historyModal" onClick={(event) => event.stopPropagation()}>
        <header className="historyModalHead">
          <div>
            <span>{copy.eyebrow}</span>
            <h3>{copy.title}</h3>
          </div>
          <button type="button" className="modalClose settingsClose" onClick={onClose}>
            关闭
          </button>
        </header>

        <div className="historyModalBody">
          <div className="historyScopeTabs" role="tablist" aria-label="历史记录范围">
            {SCOPE_TABS.map((tab) => (
              <button
                key={tab.scope}
                type="button"
                className={scope === tab.scope ? "active" : ""}
                aria-pressed={scope === tab.scope}
                onClick={() => setScope(tab.scope)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {error ? <div className="historyError">{error}</div> : null}
          {loading ? <div className="historyEmpty">正在读取本地历史记录...</div> : null}
          {!loading && grouped.length === 0 ? <div className="historyEmpty">{scope === "active" ? copy.emptyActive : copy.emptyArchived}</div> : null}
          {!loading && grouped.length > 0 ? (
            <div className="historyRecordList">
              {grouped.map((record) => (
                <HistoryRecordCard
                  key={record.id}
                  record={record}
                  scope={scope}
                  busy={busyId === record.id}
                  onLoad={() => void handleLoad(record)}
                  onArchive={() => void handleArchive(record)}
                  onRestore={() => void handleRestore(record)}
                  onPermanentDelete={() => void handlePermanentDelete(record)}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
