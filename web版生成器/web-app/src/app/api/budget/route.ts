import path from "node:path";
import { NextResponse } from "next/server";
import { getProjectPaths, isUploadedFile, normalizeFileName, parseSummaryJson, runPythonScript, saveUpload } from "../_shared/execution";
import { cleanupTempDir, createTempWorkDir, jsonError } from "../_shared/http";
import { simplifyPythonMessage } from "../_shared/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type BudgetField = "paopao" | "it168" | "itpub" | "payroll";

const BUDGET_FIELDS: BudgetField[] = ["paopao", "it168", "itpub", "payroll"];

export async function POST(req: Request) {
  const tmpDir = await createTempWorkDir("budget");

  try {
    const formData = await req.formData();
    const args: string[] = [];

    for (const field of BUDGET_FIELDS) {
      const file = formData.get(field);
      if (!isUploadedFile(file)) continue;

      const filePath = path.join(tmpDir, normalizeFileName(file.name || `${field}.xlsx`));
      await saveUpload(file, filePath);
      args.push(`--${field}`, filePath);
    }

    if (args.length === 0) {
      return jsonError("请至少上传一份预算来源文件。", 400);
    }

    const { scriptsDir } = getProjectPaths();
    const scriptPath = path.join(scriptsDir, "budget_preview_from_files.py");
    const stdout = await runPythonScript(scriptPath, [...args, "--summary-json"], scriptsDir, { timeoutMs: 120_000 });
    const payload = parseSummaryJson<unknown>(stdout);
    if (!payload) {
      return jsonError("预算解析已运行，但没有读到预算明细结果。请重新保存文件后再试。");
    }

    return NextResponse.json({
      message: "预算明细已生成",
      payload
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError(
      simplifyPythonMessage(message, {
        badWorkbookMessage: "上传的预算来源文件不是有效的 Excel 工作簿。请确认文件已保存完成后再上传。"
      })
    );
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
