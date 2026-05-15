export type BudgetHistorySummary = {
  revenue?: number;
  margin?: number;
  payroll?: number;
  profit?: number;
};

export type BudgetHistorySnapshot = {
  id?: string;
  title?: string;
  kind?: "draft" | "final";
  savedAt?: string;
  finalizedAt?: string;
  payload?: unknown | null;
  rates?: unknown;
  manualValues?: unknown;
  manualRevenueValues?: unknown;
  lastYearValues?: unknown;
  summary?: BudgetHistorySummary;
};

export const BUDGET_DRAFT_STORAGE_KEY = "st-report-budget-draft-v1";
export const BUDGET_FINAL_STORAGE_KEY = "st-report-budget-final-v1";
export const BUDGET_FINAL_LIST_STORAGE_KEY = "st-report-budget-final-list-v1";

const FINAL_VERSION_LIMIT = 30;

function canUseStorage() {
  return typeof window !== "undefined" && Boolean(window.localStorage);
}

function parseSnapshot(raw: string | null): BudgetHistorySnapshot | null {
  if (!raw) return null;
  try {
    const snapshot = JSON.parse(raw) as BudgetHistorySnapshot;
    return snapshot && typeof snapshot === "object" ? snapshot : null;
  } catch {
    return null;
  }
}

function parseSnapshotList(raw: string | null): BudgetHistorySnapshot[] {
  if (!raw) return [];
  try {
    const snapshots = JSON.parse(raw) as BudgetHistorySnapshot[];
    return Array.isArray(snapshots) ? snapshots.filter((item) => item && typeof item === "object") : [];
  } catch {
    return [];
  }
}

function timestampOf(snapshot: BudgetHistorySnapshot) {
  return snapshot.finalizedAt ?? snapshot.savedAt ?? "";
}

function snapshotId(snapshot: BudgetHistorySnapshot) {
  return snapshot.id ?? `${snapshot.kind ?? "budget"}-${timestampOf(snapshot) || Math.random().toString(36).slice(2)}`;
}

function normalizeSnapshot(snapshot: BudgetHistorySnapshot, kind: "draft" | "final", fallbackTitle: string): BudgetHistorySnapshot {
  const time = timestampOf(snapshot) || new Date().toISOString();
  return {
    ...snapshot,
    kind,
    id: snapshot.id ?? `${kind}-${time}`,
    title: snapshot.title ?? fallbackTitle,
    savedAt: snapshot.savedAt ?? time
  };
}

export function writeBudgetDraftSnapshot(snapshot: BudgetHistorySnapshot) {
  if (!canUseStorage()) return;
  window.localStorage.setItem(BUDGET_DRAFT_STORAGE_KEY, JSON.stringify(normalizeSnapshot(snapshot, "draft", "最近预算草稿")));
}

export function readBudgetDraftSnapshot() {
  if (!canUseStorage()) return null;
  const snapshot = parseSnapshot(window.localStorage.getItem(BUDGET_DRAFT_STORAGE_KEY));
  return snapshot ? normalizeSnapshot(snapshot, "draft", "最近预算草稿") : null;
}

export function appendBudgetFinalSnapshot(snapshot: BudgetHistorySnapshot) {
  if (!canUseStorage()) return;
  const next = normalizeSnapshot(snapshot, "final", "定稿预算");
  const existing = readBudgetFinalSnapshots();
  const deduped = [next, ...existing.filter((item) => snapshotId(item) !== snapshotId(next))].slice(0, FINAL_VERSION_LIMIT);
  window.localStorage.setItem(BUDGET_FINAL_LIST_STORAGE_KEY, JSON.stringify(deduped));
  window.localStorage.setItem(BUDGET_FINAL_STORAGE_KEY, JSON.stringify(next));
}

export function readBudgetFinalSnapshots() {
  if (!canUseStorage()) return [];
  const list = parseSnapshotList(window.localStorage.getItem(BUDGET_FINAL_LIST_STORAGE_KEY)).map((item) =>
    normalizeSnapshot(item, "final", "定稿预算")
  );
  const legacy = parseSnapshot(window.localStorage.getItem(BUDGET_FINAL_STORAGE_KEY));
  const versions = legacy ? [normalizeSnapshot(legacy, "final", "定稿预算"), ...list] : list;
  const byId = new Map<string, BudgetHistorySnapshot>();
  for (const version of versions) byId.set(snapshotId(version), version);
  return Array.from(byId.values()).sort((left, right) => timestampOf(right).localeCompare(timestampOf(left)));
}

export function readBudgetHistorySnapshots({ includeDraft = false }: { includeDraft?: boolean } = {}) {
  const versions = readBudgetFinalSnapshots();
  const draft = includeDraft ? readBudgetDraftSnapshot() : null;
  const all = draft ? [draft, ...versions] : versions;
  const byId = new Map<string, BudgetHistorySnapshot>();
  for (const version of all) byId.set(snapshotId(version), version);
  return Array.from(byId.values()).sort((left, right) => timestampOf(right).localeCompare(timestampOf(left)));
}

export function hasBudgetHistory({ includeDraft = false }: { includeDraft?: boolean } = {}) {
  return readBudgetHistorySnapshots({ includeDraft }).length > 0;
}
