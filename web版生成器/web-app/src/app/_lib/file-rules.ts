export const STAGE_ONE_SOURCE_EXTENSIONS = [".xls", ".xlsx"] as const;
export const STAGE_TWO_MONTHLY_EXTENSIONS = [".xlsx", ".xlsm"] as const;

export const STAGE_ONE_SOURCE_ACCEPT = STAGE_ONE_SOURCE_EXTENSIONS.join(",");
export const STAGE_TWO_MONTHLY_ACCEPT = STAGE_TWO_MONTHLY_EXTENSIONS.join(",");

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
