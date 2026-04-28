import path from "node:path";
import { NextResponse } from "next/server";
import { getProjectPaths, isUploadedFile, normalizeFileName, runPythonScript, saveUpload } from "../_shared/execution";
import { cleanupTempDir, createTempWorkDir, jsonError, parseYearMonth } from "../_shared/http";
import { parseSummaryPayload, simplifyPythonMessage } from "../_shared/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  const tmpDir = await createTempWorkDir("payroll");

  try {
    const formData = await req.formData();
    const period = parseYearMonth(formData);
    if (!period.ok) return period.response;
    const { year, month } = period.value;
    const payroll = formData.get("payroll");

    if (!isUploadedFile(payroll)) {
      return jsonError("请先上传法人表文件。", 400);
    }

    const payrollPath = path.join(tmpDir, normalizeFileName(payroll.name || "payroll.xlsx"));
    await saveUpload(payroll, payrollPath);

    const { scriptsDir } = getProjectPaths();
    const scriptPath = path.join(scriptsDir, "payroll_preview_from_file.py");

    const stdout = await runPythonScript(
      scriptPath,
      ["--year", String(year), "--month", String(month), "--payroll", payrollPath, "--summary-json"],
      scriptsDir
    );
    const summary = parseSummaryPayload(stdout);
    if (!summary) {
      return jsonError("法人表预校已运行，但没有读到核对摘要。请重新保存文件后再试。");
    }

    return NextResponse.json({
      message: "法人表预校完成（基于法人表文件）",
      summary
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError(simplifyPythonMessage(message));
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
