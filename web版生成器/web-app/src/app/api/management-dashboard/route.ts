import path from "node:path";
import { NextResponse } from "next/server";
import { ALL_MONTHS } from "../../_lib/months";
import {
  getProjectPaths,
  missingRequiredPaths,
  runPythonScript
} from "../_shared/execution";
import { cleanupTempDir, createTempWorkDir, jsonError, parseYearMonth } from "../_shared/http";
import { saveDashboardHistory } from "../_shared/history-store";
import { appendMonthFileArgs, monthsWithUploads, saveMonthUploads } from "../_shared/month-uploads";
import { describeMissingRequiredFiles, parseSummaryPayload, simplifyPythonMessage } from "../_shared/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const DIR_TEMPLATES = "templates";
const FILE_TEMPLATE = "累计决算模版.xlsx";
const PYTHON_TIMEOUT_MS = 90_000;

export async function POST(req: Request) {
  const tmpDir = await createTempWorkDir("management-dashboard");

  try {
    const formData = await req.formData();
    const period = parseYearMonth(formData);
    if (!period.ok) return period.response;
    const { year, month: currentMonth } = period.value;

    const expectedMonths = ALL_MONTHS.filter((month) => month <= currentMonth);
    const uploadPaths = await saveMonthUploads(formData, expectedMonths, tmpDir);
    const uploadedMonths = monthsWithUploads(expectedMonths, uploadPaths);
    if (uploadedMonths.length === 0) {
      return NextResponse.json({ error: "请先上传至少 1 个月度决算文件，再查看管理看板。" }, { status: 400 });
    }

    const { projectRoot, scriptsDir } = getProjectPaths();
    const builderScript = path.join(scriptsDir, "build_management_dashboard_from_monthly.py");
    const templatePath = path.join(projectRoot, DIR_TEMPLATES, FILE_TEMPLATE);
    const requiredPaths = [
      { label: "dashboard script", value: builderScript },
      { label: "template workbook", value: templatePath }
    ];
    const missing = await missingRequiredPaths(requiredPaths);
    if (missing.length) {
      return jsonError(describeMissingRequiredFiles(missing));
    }

    const scriptArgs = [
      "--year",
      String(year),
      "--template",
      templatePath,
      "--summary-json"
    ];
    appendMonthFileArgs(scriptArgs, expectedMonths, uploadPaths);

    const stdout = await runPythonScript(builderScript, scriptArgs, scriptsDir, { timeoutMs: PYTHON_TIMEOUT_MS });
    const summary = parseSummaryPayload<Record<string, unknown>>(stdout);
    if (!summary) {
      return jsonError("管理看板数据已生成，但摘要 JSON 没有成功返回。");
    }
    const history = await saveDashboardHistory({ year, endMonth: currentMonth, summary });

    return NextResponse.json({ ...summary, historyRecord: { id: history.id, title: history.title } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError(
      simplifyPythonMessage(message, {
        timeoutMessage: "管理看板生成超时，已主动中止。请先确认月度决算文件是否完整，再重试。",
        badWorkbookMessage: "管理看板生成失败：请确认上传的是正式月度决算 Excel 文件。"
      })
    );
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
