export const STAGE_ONE_SOURCE_EXTENSIONS = [".xls", ".xlsx"] as const;
export const STAGE_TWO_MONTHLY_EXTENSIONS = [".xlsx", ".xlsm"] as const;

export const STAGE_ONE_SOURCE_ACCEPT = STAGE_ONE_SOURCE_EXTENSIONS.join(",");
export const STAGE_TWO_MONTHLY_ACCEPT = STAGE_TWO_MONTHLY_EXTENSIONS.join(",");

export type StageOneFileRuleKey = "revenue" | "u8" | "payroll";

export const STAGE_ONE_FILE_SPECS: Array<{ key: StageOneFileRuleKey; matchAny: string[] }> = [
  { key: "revenue", matchAny: ["收入", "发布额"] },
  { key: "u8", matchAny: ["费用"] },
  { key: "payroll", matchAny: ["工资", "人力成本", "人工成本", "薪资", "薪酬", "人力", "社保", "法人表"] }
];

type NamedFile = {
  name: string;
};

function hasAllowedExtension(fileName: string, extensions: readonly string[]) {
  const lower = fileName.toLowerCase();
  return extensions.some((extension) => lower.endsWith(extension));
}

export function isStageOneSourceExcel(file: NamedFile) {
  return hasAllowedExtension(file.name, STAGE_ONE_SOURCE_EXTENSIONS);
}

export function isStageTwoMonthlyExcel(file: NamedFile) {
  return hasAllowedExtension(file.name, STAGE_TWO_MONTHLY_EXTENSIONS);
}

export function isExpectedStageOneFileName(key: StageOneFileRuleKey, fileName: string): boolean {
  const lower = fileName.toLowerCase();
  const slot = STAGE_ONE_FILE_SPECS.find((item) => item.key === key);
  if (!slot) return true;
  return slot.matchAny.some((kw) => lower.includes(kw.toLowerCase()));
}

export function monthTokenInFileName(fileName: string, month: string): boolean {
  const m = String(Number(month));
  if (!m || m === "0") return false;
  return fileName.includes(`${m}月`);
}
