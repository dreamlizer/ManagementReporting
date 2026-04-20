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

const DIR_GENERATED = "生成文件";
const DIR_RAW = "原始数据";
const FILE_TEMPLATE_CANDIDATES = ["决算模板-部门明细.xlsx", "决算模版-部门明细.xlsx"];
const FILE_ACCOUNT = "科目对应.xlsx";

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

async function firstExisting(paths: string[]): Promise<string> {
  for (const p of paths) {
    if (await exists(p)) return p;
  }
  return "";
}

async function findRawRevenue(rawDir: string): Promise<string> {
  const entries = await fs.readdir(rawDir, { withFileTypes: true });
  const candidates = entries
    .filter((e) => e.isFile() && /发布额/i.test(e.name) && /\.(xls|xlsx)$/i.test(e.name))
    .map((e) => path.join(rawDir, e.name));
  return firstExisting(candidates);
}

async function findRawU8(rawDir: string, month: number): Promise<string> {
  const entries = await fs.readdir(rawDir, { withFileTypes: true });
  const monthToken = `${month}月`;
  const candidates = entries
    .filter(
      (e) =>
        e.isFile() &&
        /U8运营费用/i.test(e.name) &&
        e.name.includes(monthToken) &&
        /\.(xls|xlsx)$/i.test(e.name) &&
        !e.name.startsWith("~$")
    )
    .map((e) => path.join(rawDir, e.name));
  return firstExisting(candidates);
}

async function findRawPayroll(rawDir: string, month: number): Promise<string> {
  const entries = await fs.readdir(rawDir, { withFileTypes: true });
  const monthToken = `${month}月`;
  const candidates = entries
    .filter(
      (e) =>
        e.isFile() &&
        /法人表/i.test(e.name) &&
        /个税/i.test(e.name) &&
        e.name.includes(monthToken) &&
        /\.(xls|xlsx)$/i.test(e.name) &&
        !e.name.startsWith("~$")
    )
    .map((e) => path.join(rawDir, e.name));
  return firstExisting(candidates);
}

async function runPythonScript(scriptPath: string, scriptArgs: string[], cwd: string): Promise<void> {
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

    if (result.ok) return;
    lastError = `Python command ${command.bin} failed (exit ${result.code}).\n${result.stderr || result.stdout}`;
  }

  throw new Error(lastError || "No available Python runtime.");
}

export async function POST(req: Request) {
  const workId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const tmpDir = path.join(os.tmpdir(), "st-report-web-generator", `export-${workId}`);
  await fs.mkdir(tmpDir, { recursive: true });

  try {
    const formData = await req.formData();
    const yearRaw = String(formData.get("year") ?? "").trim();
    const monthRaw = String(formData.get("month") ?? "").trim();
    const year = Number(yearRaw);
    const month = Number(monthRaw);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return NextResponse.json({ error: "Invalid year. Use 2000-2100." }, { status: 400 });
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return NextResponse.json({ error: "Invalid month. Use 1-12." }, { status: 400 });
    }

    const webAppRoot = process.cwd();
    const projectRoot = path.resolve(webAppRoot, "..");
    const workspaceRoot = path.resolve(projectRoot, "..");
    const rawDir = path.join(workspaceRoot, DIR_RAW);
    const scriptsDir = path.join(projectRoot, "core", "scripts");
    const builderScript = path.join(scriptsDir, "build_dept_monthly_from_files.py");
    const outputPath = path.join(tmpDir, `${year}-${String(month).padStart(2, "0")}-dept-settlement.xlsx`);

    const templateCandidates = FILE_TEMPLATE_CANDIDATES.map((name) => path.join(workspaceRoot, DIR_GENERATED, name));
    const templatePath = await firstExisting(templateCandidates);
    const accountMappingPath = path.join(workspaceRoot, DIR_RAW, FILE_ACCOUNT);
    const entityMappingCandidates = [
      path.join(projectRoot, "core", "config", "entity_mapping.yaml"),
      path.join(workspaceRoot, "workbuddy code", "config", "entity_mapping.yaml")
    ];
    const entityMappingPath = await firstExisting(entityMappingCandidates);

    const revenueUpload = formData.get("revenue");
    const u8Upload = formData.get("u8");
    const payrollUpload = formData.get("payroll");

    const revenueUploadPath =
      revenueUpload instanceof File ? path.join(tmpDir, normalizeFileName(revenueUpload.name || "revenue.xlsx")) : "";
    const u8UploadPath = u8Upload instanceof File ? path.join(tmpDir, normalizeFileName(u8Upload.name || "u8.xlsx")) : "";
    const payrollUploadPath =
      payrollUpload instanceof File ? path.join(tmpDir, normalizeFileName(payrollUpload.name || "payroll.xlsx")) : "";

    if (revenueUpload instanceof File) await saveUpload(revenueUpload, revenueUploadPath);
    if (u8Upload instanceof File) await saveUpload(u8Upload, u8UploadPath);
    if (payrollUpload instanceof File) await saveUpload(payrollUpload, payrollUploadPath);

    const revenuePath = revenueUploadPath || (await findRawRevenue(rawDir));
    const u8Path = u8UploadPath || (await findRawU8(rawDir, month));
    const payrollPath = payrollUploadPath || (await findRawPayroll(rawDir, month));

    const requiredPaths = [
      { label: "builder script", value: builderScript },
      { label: "template workbook", value: templatePath },
      { label: "account mapping", value: accountMappingPath },
      { label: "entity mapping", value: entityMappingPath },
      { label: "revenue source", value: revenuePath },
      { label: "u8 source", value: u8Path },
      { label: "payroll source", value: payrollPath }
    ];

    const missing: string[] = [];
    for (const item of requiredPaths) {
      if (!item.value || !(await exists(item.value))) missing.push(item.label);
    }
    if (missing.length) {
      return NextResponse.json({ error: `Missing required files: ${missing.join(", ")}` }, { status: 500 });
    }

    const scriptArgs = [
      "--year",
      String(year),
      "--month",
      String(month),
      "--revenue",
      revenuePath,
      "--u8",
      u8Path,
      "--payroll",
      payrollPath,
      "--template",
      templatePath,
      "--account-mapping",
      accountMappingPath,
      "--entity-mapping",
      entityMappingPath,
      "--output",
      outputPath
    ];

    await runPythonScript(builderScript, scriptArgs, scriptsDir);

    const output = await fs.readFile(outputPath);
    const fileName = `${year}年${String(month).padStart(2, "0")}月部门决算.xlsx`;
    return new NextResponse(output, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "X-Output-Filename": encodeURIComponent(fileName)
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: `Export failed: ${message}` }, { status: 500 });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
