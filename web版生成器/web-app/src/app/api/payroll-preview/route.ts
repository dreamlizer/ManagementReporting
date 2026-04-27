import path from "node:path";
import { NextResponse } from "next/server";
import { getProjectPaths, isUploadedFile, normalizeFileName, runPythonScript, saveUpload } from "../_shared/execution";
import { cleanupTempDir, createTempWorkDir, jsonError, parseYearMonth } from "../_shared/http";
import { parseSummaryPayload } from "../_shared/summary";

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
      return jsonError("Please upload payroll workbook first.", 400);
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
      return jsonError("Payroll preview summary not found in python output.");
    }

    return NextResponse.json({
      message: "法人表预校完成（基于法人表文件）",
      summary
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError(`Preview failed: ${message}`);
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
