import path from "node:path";
import { monthSlotKey, type MonthNumber, type MonthSlotKey } from "../../_lib/months";
import { isUploadedFile, normalizeFileName, saveUpload } from "./execution";

export type MonthUploadPaths = Partial<Record<MonthSlotKey, string>>;

export function hasMonthUpload(formData: FormData, months: readonly MonthNumber[]): boolean {
  return months.some((month) => isUploadedFile(formData.get(monthSlotKey(month))));
}

export async function saveMonthUploads(formData: FormData, months: readonly MonthNumber[], tmpDir: string): Promise<MonthUploadPaths> {
  const uploadPaths: MonthUploadPaths = {};

  for (const month of months) {
    const key = monthSlotKey(month);
    const file = formData.get(key);
    if (!isUploadedFile(file)) continue;

    const normalized = normalizeFileName(file.name || `${key}.xlsx`);
    const filePath = path.join(tmpDir, normalized);
    await saveUpload(file, filePath);
    uploadPaths[key] = filePath;
  }

  return uploadPaths;
}

export function monthsWithUploads(months: readonly MonthNumber[], uploadPaths: MonthUploadPaths): MonthNumber[] {
  return months.filter((month) => Boolean(uploadPaths[monthSlotKey(month)]));
}

export function appendMonthFileArgs(args: string[], months: readonly MonthNumber[], uploadPaths: MonthUploadPaths): void {
  for (const month of months) {
    const key = monthSlotKey(month);
    const filePath = uploadPaths[key];
    if (filePath) args.push(`--${key}`, filePath);
  }
}
