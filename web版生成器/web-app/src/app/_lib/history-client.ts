export type HistoryKind = "stage1" | "stage2" | "dashboard";
export type HistoryScope = "active" | "archived" | "all";

export type HistoryFileEntry = {
  key: string;
  label: string;
  originalName: string;
  storedName: string;
  size: number;
  month?: number;
};

export type HistoryDashboardMetrics = {
  publishAmount?: number;
  grossProfit?: number;
  laborCost?: number;
  profit?: number;
};

export type HistoryRecord = {
  id: string;
  kind: HistoryKind;
  title: string;
  year: number;
  month?: number;
  endMonth?: number;
  periodLabel: string;
  savedAt: string;
  savedAtLabel: string;
  archivedAt?: string;
  archivedAtLabel?: string;
  folderPath: string;
  files: HistoryFileEntry[];
  outputs?: HistoryFileEntry[];
  dashboard?: HistoryDashboardMetrics;
};

async function readError(response: Response, fallback: string): Promise<Error> {
  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  return new Error(payload?.error ?? fallback);
}

export async function listHistoryRecords(kind: HistoryKind, scope: HistoryScope = "active"): Promise<HistoryRecord[]> {
  const response = await fetch(`/api/history?kind=${encodeURIComponent(kind)}&scope=${encodeURIComponent(scope)}`, { cache: "no-store" });
  if (!response.ok) {
    throw await readError(response, "历史记录读取失败。请稍后重试。");
  }
  const payload = (await response.json()) as { records?: HistoryRecord[] };
  return payload.records ?? [];
}

export async function archiveHistoryRecord(kind: HistoryKind, id: string): Promise<void> {
  const response = await fetch(`/api/history?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok) {
    throw await readError(response, "历史记录归档失败。请稍后重试。");
  }
}

export async function restoreHistoryRecord(kind: HistoryKind, id: string): Promise<void> {
  const response = await fetch(`/api/history?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "restore" })
  });
  if (!response.ok) {
    throw await readError(response, "历史记录恢复失败。请稍后重试。");
  }
}

export async function deleteHistoryRecord(kind: HistoryKind, id: string): Promise<void> {
  const response = await fetch(`/api/history?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}&permanent=1`, {
    method: "DELETE"
  });
  if (!response.ok) {
    throw await readError(response, "历史记录彻底删除失败。请稍后重试。");
  }
}

export async function loadHistoryRecordFiles(record: HistoryRecord): Promise<Record<string, File>> {
  const entries = await Promise.all(
    record.files.map(async (file) => {
      const response = await fetch(
        `/api/history/file?kind=${encodeURIComponent(record.kind)}&id=${encodeURIComponent(record.id)}&key=${encodeURIComponent(file.key)}`,
        { cache: "no-store" }
      );
      if (!response.ok) {
        throw await readError(response, `历史文件读取失败：${file.originalName}`);
      }
      const blob = await response.blob();
      const encodedName = response.headers.get("X-Original-Filename");
      const fileName = encodedName ? decodeURIComponent(encodedName) : file.originalName;
      return [file.key, new File([blob], fileName, { type: blob.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })] as const;
    })
  );

  return Object.fromEntries(entries);
}

export function formatHistoryWan(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return "--";
  const text = Math.abs(value).toLocaleString("zh-CN", { maximumFractionDigits: 0 });
  return value < 0 ? `(${text})` : text;
}
