import path from "node:path";
import { NextResponse } from "next/server";
import { getProjectPaths, isUploadedFile, normalizeFileName, runPythonScript, saveUpload } from "../_shared/execution";
import { cleanupTempDir, createTempWorkDir, jsonError, parseYearMonth } from "../_shared/http";
import { parseSummaryPayload, simplifyPythonMessage } from "../_shared/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  const tmpDir = await createTempWorkDir("preview");

  try {
    const formData = await req.formData();
    const period = parseYearMonth(formData);
    if (!period.ok) return period.response;
    const { year, month } = period.value;
    const revenue = formData.get("revenue");

    if (!isUploadedFile(revenue)) {
      return jsonError("Please upload revenue workbook first.", 400);
    }

    const revenuePath = path.join(tmpDir, normalizeFileName(revenue.name || "revenue.xlsx"));
    await saveUpload(revenue, revenuePath);

    const { scriptsDir } = getProjectPaths();
    const scriptPath = path.join(scriptsDir, "revenue_preview_from_file.py");

    const stdout = await runPythonScript(
      scriptPath,
      ["--year", String(year), "--month", String(month), "--revenue", revenuePath, "--summary-json"],
      scriptsDir
    );
    const summary = parseSummaryPayload(stdout);
    if (!summary) {
      return jsonError("Preview summary not found in python output.");
    }

    return NextResponse.json({
      message: "收入成本预校成功（仅使用发布额成本明细）",
      summary
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("xlrd") || message.includes("XLRDError")) {
      return NextResponse.json(
        {
          error: "当前 Python 环境缺少读取 .xls 的依赖（xlrd）。请安装 xlrd，或先将 .xls 转成 .xlsx 后再上传。"
        },
        { status: 500 }
      );
    }
    return jsonError(`Preview failed: ${simplifyPythonMessage(message, {
      badWorkbookMessage: "上传的发布额成本明细不是有效的 Excel 工作簿。请确认文件已保存完成后再上传。"
    })}`);
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
