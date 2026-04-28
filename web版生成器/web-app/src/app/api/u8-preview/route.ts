import path from "node:path";
import { NextResponse } from "next/server";
import {
  ENTITY_MAPPING_MISSING_ERROR,
  getEntityMappingPath,
  getProjectPaths,
  isUploadedFile,
  missingRequiredPaths,
  normalizeFileName,
  runPythonScript,
  saveUpload
} from "../_shared/execution";
import { cleanupTempDir, createTempWorkDir, jsonError } from "../_shared/http";
import { describeMissingRequiredFiles, parseSummaryPayload, simplifyPythonMessage } from "../_shared/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const DIR_RAW = "\u539f\u59cb\u6570\u636e";
const FILE_ACCOUNT = "\u79d1\u76ee\u5bf9\u5e94.xlsx";

export async function POST(req: Request) {
  const tmpDir = await createTempWorkDir("u8");

  try {
    const formData = await req.formData();
    const u8 = formData.get("u8");
    if (!isUploadedFile(u8)) {
      return jsonError("请先上传 U8 运营费用文件。", 400);
    }

    const u8Path = path.join(tmpDir, normalizeFileName(u8.name || "u8.xlsx"));
    await saveUpload(u8, u8Path);

    const { projectRoot, workspaceRoot, scriptsDir } = getProjectPaths();
    const scriptPath = path.join(scriptsDir, "u8_preview_from_file.py");
    const accountMappingPath = path.join(workspaceRoot, DIR_RAW, FILE_ACCOUNT);
    const entityMappingPath = getEntityMappingPath(projectRoot);

    const requiredPaths = [
      { label: "u8 preview script", value: scriptPath },
      { label: "account mapping", value: accountMappingPath },
      { label: "entity mapping", value: entityMappingPath }
    ];
    const missing = await missingRequiredPaths(requiredPaths);
    if (missing.length) {
      if (missing.includes("entity mapping")) return jsonError(ENTITY_MAPPING_MISSING_ERROR);
      return jsonError(describeMissingRequiredFiles(missing));
    }

    const stdout = await runPythonScript(
      scriptPath,
      ["--u8", u8Path, "--account-mapping", accountMappingPath, "--entity-mapping", entityMappingPath, "--summary-json"],
      scriptsDir
    );
    const summary = parseSummaryPayload(stdout);
    if (!summary) {
      return jsonError("U8 预校已运行，但没有读到核对摘要。请重新保存文件后再试。");
    }
    return NextResponse.json({
      message: "U8预校完成（基于U8文件）",
      summary
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError(simplifyPythonMessage(message));
  } finally {
    await cleanupTempDir(tmpDir);
  }
}
