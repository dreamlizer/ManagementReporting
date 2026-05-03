"use client";

import { STAGE_ONE_COPY } from "./content";
import type { DownloadPayload } from "../_lib/download-payload";

export type ResultState =
  | { type: "idle"; message: string }
  | { type: "loading"; message: string }
  | { type: "warn"; message: string }
  | { type: "ok"; message: string }
  | { type: "error"; message: string };

export type FileKey = "revenue" | "u8" | "payroll";
export type FileState = Record<FileKey, string>;

export type ValidationRow = {
  metric: string;
  source: string;
  target: string;
  diff: string;
  status: "pass" | "warn" | "pending";
};

export type RevenuePanel = {
  name: string;
  sourcePublish: number;
  sourceCost: number;
  targetPublish: number;
  targetCost: number;
};

export type RevenueTotalCheck = {
  sourcePublish: number;
  sourceCost: number;
  targetPublish: number;
  targetCost: number;
  diffPublish: number;
  diffCost: number;
  status: "pass" | "warn" | "pending";
};

export type PayrollHeadcountSummary = {
  formal: number;
  intern: number;
  outsourced: number;
  total: number;
};

export type U8ControlSheetRow = {
  sheet: string;
  controlTotal: number;
  operatingPick: number;
  operatingNonPick: number;
  nonOperatingPick: number;
  nonOperatingNonPick: number;
  totalCheck: number;
  diff: number;
  status: "pass" | "warn" | "pending";
};

export type U8ControlCheck = {
  sourceControlTotal: number;
  sourceMappedTotal: number;
  sourceMappedFinanceTotal: number;
  operatingPickTotal: number;
  operatingNonPickTotal: number;
  nonOperatingPickTotal: number;
  nonOperatingNonPickTotal: number;
  bucketTotal: number;
  targetOperatingPickTotal: number;
  targetOperatingNonPickTotal: number;
  targetNonOperatingPickTotal: number;
  targetNonOperatingNonPickTotal: number;
  targetBucketTotal: number;
  targetWrittenTotal: number;
  diffOperatingPick: number;
  diffOperatingNonPick: number;
  diffNonOperatingPick: number;
  diffNonOperatingNonPick: number;
  diffBucketTotal: number;
  diffControlVsMapped: number;
  diffMappedVsTarget: number;
  diffControlVsTarget: number;
  status: "pass" | "warn" | "pending";
  sheetRows: U8ControlSheetRow[];
};

export type ValidationSummary = {
  generatedFile?: string;
  generatedAt?: string;
  rows: ValidationRow[];
  notes: string[];
  revenuePanels?: RevenuePanel[];
  revenueTotalCheck?: RevenueTotalCheck;
  u8ControlCheck?: U8ControlCheck;
  payrollHeadcount?: PayrollHeadcountSummary;
};

export type ExportPayload = DownloadPayload;

export type DetailModalKind = "revenue" | "u8" | null;

export type StageOneText = (typeof STAGE_ONE_COPY)[keyof typeof STAGE_ONE_COPY];

export type StageOneFileSlot = {
  key: FileKey;
  label: string;
  matchAny: string[];
};
