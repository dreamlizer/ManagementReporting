import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { NextResponse } from "next/server";
import { getPythonCommands, type PythonCommand } from "../_shared/python";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const PYTHON_COMMANDS: PythonCommand[] = getPythonCommands();

function normalizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
}

async function saveUpload(file: File, filePath: string): Promise<void> {
  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(filePath, buffer);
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
  const tmpDir = path.join(os.tmpdir(), "st-report-web-generator", `preview-${workId}`);
  await fs.mkdir(tmpDir, { recursive: true });

  try {
    const formData = await req.formData();
    const yearRaw = String(formData.get("year") ?? "").trim();
    const monthRaw = String(formData.get("month") ?? "").trim();
    const revenue = formData.get("revenue");

    const year = Number(yearRaw);
    const month = Number(monthRaw);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return NextResponse.json({ error: "Invalid year. Use 2000-2100." }, { status: 400 });
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return NextResponse.json({ error: "Invalid month. Use 1-12." }, { status: 400 });
    }
    if (!(revenue instanceof File)) {
      return NextResponse.json({ error: "Please upload revenue workbook first." }, { status: 400 });
    }

    const revenuePath = path.join(tmpDir, normalizeFileName(revenue.name || "revenue.xlsx"));
    await saveUpload(revenue, revenuePath);

    const webAppRoot = process.cwd();
    const projectRoot = path.resolve(webAppRoot, "..");
    const scriptsDir = path.join(projectRoot, "core", "scripts");
    const scriptPath = path.join(scriptsDir, "revenue_preview_from_file.py");

    const stdout = await runPythonScript(
      scriptPath,
      ["--year", String(year), "--month", String(month), "--revenue", revenuePath, "--summary-json"],
      scriptsDir
    );
    const line = stdout
      .split(/\r?\n/)
      .find((item) => item.startsWith("SUMMARY_JSON:"));
    if (!line) {
      return NextResponse.json({ error: "Preview summary not found in python output." }, { status: 500 });
    }

    const summary = JSON.parse(line.slice("SUMMARY_JSON:".length));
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
    return NextResponse.json({ error: `Preview failed: ${message}` }, { status: 500 });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
