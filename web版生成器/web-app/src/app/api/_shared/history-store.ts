import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { getProjectPaths, normalizeFileName } from "./execution";

export type HistoryKind = "stage1" | "stage2" | "dashboard";
export type HistoryListScope = "active" | "archived" | "all";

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

export type HistoryManifest = {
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

type SourceFileInput = {
  key: string;
  label: string;
  originalName: string;
  path: string;
  month?: number;
};

type StageOneHistoryInput = {
  year: number;
  month: number;
  files: SourceFileInput[];
  output?: SourceFileInput;
};

type StageTwoHistoryInput = {
  year: number;
  endMonth: number;
  files: SourceFileInput[];
  output?: SourceFileInput;
};

type DashboardHistoryInput = {
  year: number;
  endMonth: number;
  summary: Record<string, unknown>;
};

const KIND_DIR: Record<HistoryKind, string> = {
  stage1: "第一阶段-当月部门明细",
  stage2: "第二阶段-累计汇总",
  dashboard: "管理看板"
};

const SOURCE_DIR = "源文件";
const OUTPUT_DIR = "生成结果";
const DASHBOARD_FILE = "management-dashboard.json";
const MANIFEST_FILE = "manifest.json";

function historyRoot() {
  const configuredRoot = process.env.ST_REPORT_HISTORY_ROOT?.trim();
  if (configuredRoot) return path.resolve(configuredRoot);
  return path.join(getProjectPaths().projectRoot, "历史记录");
}

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function formatLocalTimestamp(date = new Date()) {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hour = pad2(date.getHours());
  const minute = pad2(date.getMinutes());
  const second = pad2(date.getSeconds());
  return {
    idPrefix: `${year}${month}${day}-${hour}${minute}${second}`,
    label: `${year}-${month}-${day} ${hour}:${minute}:${second}`
  };
}

function monthPeriodLabel(year: number, month: number) {
  return `${year}年${pad2(month)}月`;
}

function cumulativePeriodLabel(year: number, endMonth: number) {
  return `${year}年01-${pad2(endMonth)}月`;
}

function safeSegment(value: string) {
  return normalizeFileName(value).replace(/\s+/g, "");
}

function recordBase(kind: HistoryKind, year: number, periodLabel: string, id: string) {
  return path.join(historyRoot(), KIND_DIR[kind], String(year), safeSegment(periodLabel), id);
}

async function writeJson(filePath: string, payload: unknown) {
  await fs.writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

async function copyHistoryFile(file: SourceFileInput, targetDir: string, prefix: string): Promise<HistoryFileEntry> {
  await fs.mkdir(targetDir, { recursive: true });
  const storedName = `${prefix}-${normalizeFileName(file.originalName || `${file.key}.xlsx`)}`;
  const targetPath = path.join(targetDir, storedName);
  await fs.copyFile(file.path, targetPath);
  const stat = await fs.stat(targetPath);
  return {
    key: file.key,
    label: file.label,
    originalName: file.originalName,
    storedName,
    size: stat.size,
    month: file.month
  };
}

async function readManifest(filePath: string): Promise<HistoryManifest | null> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw) as HistoryManifest;
  } catch {
    return null;
  }
}

async function collectManifestPaths(baseDir: string): Promise<string[]> {
  const results: string[] = [];

  async function walk(dir: string) {
    let entries: import("node:fs").Dirent[] = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && entry.name === MANIFEST_FILE) {
        results.push(fullPath);
      }
    }
  }

  await walk(baseDir);
  return results;
}

async function saveManifest(
  kind: HistoryKind,
  year: number,
  periodLabel: string,
  title: string,
  manifestPatch: Omit<HistoryManifest, "id" | "kind" | "title" | "year" | "periodLabel" | "savedAt" | "savedAtLabel" | "folderPath">
) {
  const timestamp = formatLocalTimestamp();
  const id = `${timestamp.idPrefix}-${randomUUID().slice(0, 8)}__${safeSegment(periodLabel)}`;
  const recordDir = recordBase(kind, year, periodLabel, id);
  await fs.mkdir(recordDir, { recursive: true });

  const manifest: HistoryManifest = {
    id,
    kind,
    title,
    year,
    periodLabel,
    savedAt: new Date().toISOString(),
    savedAtLabel: timestamp.label,
    folderPath: path.relative(historyRoot(), recordDir),
    ...manifestPatch
  };

  return { manifest, recordDir };
}

export async function saveStageOneHistory(input: StageOneHistoryInput): Promise<HistoryManifest> {
  const periodLabel = monthPeriodLabel(input.year, input.month);
  const { manifest, recordDir } = await saveManifest("stage1", input.year, periodLabel, `第一阶段｜${periodLabel}`, {
    month: input.month,
    files: []
  });

  const sourceDir = path.join(recordDir, SOURCE_DIR);
  const files: HistoryFileEntry[] = [];
  for (const [index, file] of input.files.entries()) {
    files.push(await copyHistoryFile(file, sourceDir, `${pad2(index + 1)}-${file.label}`));
  }

  const outputs: HistoryFileEntry[] = [];
  if (input.output) {
    outputs.push(await copyHistoryFile(input.output, path.join(recordDir, OUTPUT_DIR), "01-部门决算结果"));
  }

  const finalManifest = { ...manifest, files, outputs };
  await writeJson(path.join(recordDir, MANIFEST_FILE), finalManifest);
  return finalManifest;
}

export async function saveStageTwoHistory(input: StageTwoHistoryInput): Promise<HistoryManifest> {
  const periodLabel = cumulativePeriodLabel(input.year, input.endMonth);
  const { manifest, recordDir } = await saveManifest("stage2", input.year, periodLabel, `第二阶段｜${periodLabel}`, {
    endMonth: input.endMonth,
    files: []
  });

  const sourceDir = path.join(recordDir, SOURCE_DIR);
  const files: HistoryFileEntry[] = [];
  for (const file of input.files.sort((left, right) => (left.month ?? 0) - (right.month ?? 0))) {
    files.push(await copyHistoryFile(file, sourceDir, `${pad2(file.month ?? files.length + 1)}月`));
  }

  const outputs: HistoryFileEntry[] = [];
  if (input.output) {
    outputs.push(await copyHistoryFile(input.output, path.join(recordDir, OUTPUT_DIR), "01-部门分月汇总结果"));
  }

  const finalManifest = { ...manifest, files, outputs };
  await writeJson(path.join(recordDir, MANIFEST_FILE), finalManifest);
  return finalManifest;
}

export async function saveDashboardHistory(input: DashboardHistoryInput): Promise<HistoryManifest> {
  const periodLabel = cumulativePeriodLabel(input.year, input.endMonth);
  const overview = (input.summary.overview ?? {}) as Partial<HistoryDashboardMetrics>;
  const { manifest, recordDir } = await saveManifest("dashboard", input.year, periodLabel, `管理看板｜${periodLabel}`, {
    endMonth: input.endMonth,
    files: [],
    dashboard: {
      publishAmount: typeof overview.publishAmount === "number" ? overview.publishAmount : undefined,
      grossProfit: typeof overview.grossProfit === "number" ? overview.grossProfit : undefined,
      laborCost: typeof overview.laborCost === "number" ? overview.laborCost : undefined,
      profit: typeof overview.profit === "number" ? overview.profit : undefined
    }
  });

  await writeJson(path.join(recordDir, DASHBOARD_FILE), input.summary);
  await writeJson(path.join(recordDir, MANIFEST_FILE), manifest);
  return manifest;
}

export async function listHistory(kind: HistoryKind, scope: HistoryListScope = "active"): Promise<HistoryManifest[]> {
  const baseDir = path.join(historyRoot(), KIND_DIR[kind]);
  const manifestPaths = await collectManifestPaths(baseDir);
  const manifests = (await Promise.all(manifestPaths.map(readManifest))).filter(Boolean) as HistoryManifest[];
  return manifests
    .filter((manifest) => manifest.kind === kind)
    .filter((manifest) => {
      if (scope === "all") return true;
      const archived = Boolean(manifest.archivedAt);
      return scope === "archived" ? archived : !archived;
    })
    .sort((left, right) => right.savedAt.localeCompare(left.savedAt));
}

export async function findHistory(kind: HistoryKind, id: string): Promise<{ manifest: HistoryManifest; recordDir: string } | null> {
  const records = await listHistory(kind, "all");
  const manifest = records.find((item) => item.id === id);
  if (!manifest) return null;
  const recordDir = path.join(historyRoot(), manifest.folderPath);
  return { manifest, recordDir };
}

export async function archiveHistory(kind: HistoryKind, id: string): Promise<HistoryManifest | null> {
  const found = await findHistory(kind, id);
  if (!found) return null;
  if (found.manifest.archivedAt) return found.manifest;

  const timestamp = formatLocalTimestamp();
  const manifest: HistoryManifest = {
    ...found.manifest,
    archivedAt: new Date().toISOString(),
    archivedAtLabel: timestamp.label
  };
  await writeJson(path.join(found.recordDir, MANIFEST_FILE), manifest);
  return manifest;
}

export async function restoreHistory(kind: HistoryKind, id: string): Promise<HistoryManifest | null> {
  const found = await findHistory(kind, id);
  if (!found) return null;

  const manifest: HistoryManifest = { ...found.manifest };
  delete manifest.archivedAt;
  delete manifest.archivedAtLabel;
  await writeJson(path.join(found.recordDir, MANIFEST_FILE), manifest);
  return manifest;
}

export async function deleteHistory(kind: HistoryKind, id: string): Promise<boolean> {
  const found = await findHistory(kind, id);
  if (!found) return false;
  await fs.rm(found.recordDir, { recursive: true, force: true });
  return true;
}

export async function readHistorySourceFile(kind: HistoryKind, id: string, key: string) {
  const found = await findHistory(kind, id);
  if (!found) return null;
  const file = found.manifest.files.find((item) => item.key === key);
  if (!file) return null;
  const filePath = path.join(found.recordDir, SOURCE_DIR, file.storedName);
  return {
    manifest: found.manifest,
    file,
    bytes: await fs.readFile(filePath)
  };
}

export async function readDashboardHistory(id: string) {
  const found = await findHistory("dashboard", id);
  if (!found) return null;
  const raw = await fs.readFile(path.join(found.recordDir, DASHBOARD_FILE), "utf8");
  return {
    manifest: found.manifest,
    summary: JSON.parse(raw) as Record<string, unknown>
  };
}
