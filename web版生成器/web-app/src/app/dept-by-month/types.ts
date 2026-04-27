"use client";

import type { MonthNumber, MonthSlotKey } from "../_lib/months";
import type { DownloadPayload } from "../_lib/download-payload";

export type SlotKey = MonthSlotKey;
export type QuarterMonth = MonthNumber;
export type DropZoneKey = "bulk";

export type ResultState =
  | { type: "idle"; message: string }
  | { type: "loading"; message: string }
  | { type: "ok"; message: string }
  | { type: "error"; message: string };

export type MonthFiles = Partial<Record<QuarterMonth, File>>;

export type MonthCheck = {
  month: number;
  status: "pass" | "warn" | "pending";
  status_label: string;
  fileName: string;
  note: string;
  sheetCount: number;
  copiedCells: number;
  formulaCells: number;
  mismatches: number;
};

export type SheetCheck = {
  month: number;
  targetSheet: string;
  sourceCol: string;
  sourceLabel: string;
  targetCol: string;
  copiedCells: number;
  formulaCells: number;
  publishAmount: number;
  grossProfit: number;
  laborCostSubtotal: number;
  operatingExpenseTotal: number;
  profit: number;
  status: "pass" | "warn" | "pending";
  status_label: string;
};

export type ValidationSummary = {
  generatedFile?: string;
  generatedAt?: string;
  notes: string[];
  monthChecks: MonthCheck[];
  sheetChecks: SheetCheck[];
};

export type AccumulatedOverview = {
  publishAmount: number;
  grossProfit: number;
  laborCostSubtotal: number;
  profit: number;
};

export type ExportPayload = DownloadPayload;

export type OverviewCard = {
  label: string;
  value: string;
  hint: string;
  tone: "neutral" | "positive" | "negative";
  empty: boolean;
};
