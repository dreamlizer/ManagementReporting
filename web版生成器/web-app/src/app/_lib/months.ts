export const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export type MonthNumber = (typeof ALL_MONTHS)[number];
export type MonthSlotKey = `month${MonthNumber}`;

export function parseMonthNumber(value: string | null | undefined): MonthNumber | null {
  const month = Number(value);
  if (ALL_MONTHS.includes(month as MonthNumber)) return month as MonthNumber;
  return null;
}

export function monthLabel(month: MonthNumber) {
  return `${month}月`;
}

export function cumulativeMonthLabel(month: MonthNumber) {
  return month === 1 ? "1月" : `1~${month}月`;
}

export function monthBadge(month: MonthNumber) {
  return `M${String(month).padStart(2, "0")}`;
}

export function monthSlotKey(month: MonthNumber): MonthSlotKey {
  return `month${month}` as MonthSlotKey;
}

export function monthTitle(month: MonthNumber) {
  return `${month}月调整版月度决算`;
}

export function extractMonthFromFileName(fileName: string): MonthNumber | null {
  const match = fileName.match(/(?:^|[^0-9])(0?[1-9]|1[0-2])月/);
  if (!match) return null;
  return parseMonthNumber(match[1]);
}
