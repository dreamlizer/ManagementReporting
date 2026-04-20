import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import os from "node:os";
import { NextResponse } from "next/server";
import { getPythonCommands, type PythonCommand } from "../_shared/python";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const DIR_RAW = "\u539f\u59cb\u6570\u636e";
const FILE_ACCOUNT = "\u79d1\u76ee\u5bf9\u5e94.xlsx";

const PYTHON_COMMANDS: PythonCommand[] = getPythonCommands();

function normalizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
}

async function saveUpload(file: File, filePath: string): Promise<void> {
  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(filePath, buffer);
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function runPythonScript(scriptPath: string, scriptArgs: string[], cwd: string): Promise<string> {
  let lastError = "";
  for (const command of PYTHON_COMMANDS) {
    const args = [...(command.prefixArgs ?? []), scriptPath, ...scriptArgs];
    const result = await new Promise<{ ok: boolean; stdout: string; stderr: string; code: number }>((resolve) => {
      const child = spawn(command.bin, args, { cwd });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += String(chunk);
      });
      child.stderr.on("data", (chunk) => {
        stderr += String(chunk);
      });
      child.on("error", (error) => {
        resolve({ ok: false, stdout, stderr: `${stderr}\n${error.message}`, code: -1 });
      });
      child.on("close", (code) => {
        resolve({ ok: code === 0, stdout, stderr, code: code ?? -1 });
      });
    });
    if (result.ok) return result.stdout;
    lastError = `Python command ${command.bin} failed (exit ${result.code}).\n${result.stderr || result.stdout}`;
  }
  throw new Error(lastError || "No available Python runtime.");
}

export async function POST(req: Request) {
  const workId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const tmpDir = path.join(os.tmpdir(), "st-report-web-generator", `u8-${workId}`);
  await fs.mkdir(tmpDir, { recursive: true });

  try {
    const formData = await req.formData();
    const u8 = formData.get("u8");
    if (!(u8 instanceof File)) {
      return NextResponse.json({ error: "Please upload U8 expense workbook." }, { status: 400 });
    }

    const u8Path = path.join(tmpDir, normalizeFileName(u8.name || "u8.xlsx"));
    await saveUpload(u8, u8Path);

    const webAppRoot = process.cwd();
    const projectRoot = path.resolve(webAppRoot, "..");
    const workspaceRoot = path.resolve(projectRoot, "..");
    const scriptsDir = path.join(projectRoot, "core", "scripts");
    const scriptPath = path.join(scriptsDir, "u8_preview_from_file.py");
    const accountMappingPath = path.join(workspaceRoot, DIR_RAW, FILE_ACCOUNT);
    const entityMappingCandidates = [
      path.join(projectRoot, "core", "config", "entity_mapping.yaml"),
      path.join(workspaceRoot, "workbuddy code", "config", "entity_mapping.yaml")
    ];
    const resolvedCandidates = await Promise.all(
      entityMappingCandidates.map(async (candidate) => ((await exists(candidate)) ? candidate : ""))
    );
    const entityMappingPath = resolvedCandidates.find(Boolean) || "";

    const requiredPaths = [
      { label: "u8 preview script", value: scriptPath },
      { label: "account mapping", value: accountMappingPath },
      { label: "entity mapping", value: entityMappingPath }
    ];
    const missing: string[] = [];
    for (const item of requiredPaths) {
      if (!item.value || !(await exists(item.value))) missing.push(item.label);
    }
    if (missing.length) {
      return NextResponse.json({ error: `Missing required files: ${missing.join(", ")}` }, { status: 500 });
    }

    const stdout = await runPythonScript(
      scriptPath,
      ["--u8", u8Path, "--account-mapping", accountMappingPath, "--entity-mapping", entityMappingPath, "--summary-json"],
      scriptsDir
    );
    const line = stdout
      .split(/\r?\n/)
      .find((item) => item.startsWith("SUMMARY_JSON:"));
    if (!line) {
      return NextResponse.json({ error: "U8 preview summary not found in python output." }, { status: 500 });
    }
    const summary = JSON.parse(line.slice("SUMMARY_JSON:".length));
    return NextResponse.json({
      message: "U8预校完成（基于U8文件）",
      summary
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: `Preview failed: ${message}` }, { status: 500 });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
