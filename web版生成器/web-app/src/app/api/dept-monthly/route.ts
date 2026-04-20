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

type ValidationRow = {
  metric: string;
  source: string;
  target: string;
  diff: string;
  status: "pass" | "warn" | "pending";
};

type ValidationSummary = {
  generatedFile: string;
  generatedAt: string;
  rows: ValidationRow[];
  notes: string[];
  revenuePanels?: Array<{
    name: string;
    sourcePublish: number;
    sourceCost: number;
    targetPublish: number;
    targetCost: number;
  }>;
  revenueTotalCheck?: {
    sourcePublish: number;
    sourceCost: number;
    targetPublish: number;
    targetCost: number;
    diffPublish: number;
    diffCost: number;
    status: "pass" | "warn" | "pending";
  };
  u8ControlCheck?: {
    sourceControlTotal: number;
    sourceMappedTotal: number;
    sourceMappedFinanceTotal: number;
    targetWrittenTotal: number;
    diffControlVsMapped: number;
    diffMappedVsTarget: number;
    diffControlVsTarget: number;
    status: "pass" | "warn" | "pending";
    sheetRows: Array<{
      sheet: string;
      controlTotal: number;
      mappedTotal: number;
      diff: number;
      status: "pass" | "warn" | "pending";
    }>;
  };
};

const DIR_GENERATED = "\u751f\u6210\u6587\u4ef6";
const DIR_RAW = "\u539f\u59cb\u6570\u636e";
const FILE_TEMPLATE_CANDIDATES = [
  "\u51b3\u7b97\u6a21\u677f-\u90e8\u95e8\u660e\u7ec6.xlsx",
  "\u51b3\u7b97\u6a21\u7248-\u90e8\u95e8\u660e\u7ec6.xlsx"
];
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

function parseSummaryFromStdout(stdout: string, fileName: string): ValidationSummary {
  const line = stdout
    .split(/\r?\n/)
    .find((item) => item.startsWith("SUMMARY_JSON:"));
  if (!line) {
    return {
      generatedFile: fileName,
      generatedAt: new Date().toISOString(),
      rows: [],
      notes: ["Generation finished, but summary json was not found in python output."]
    };
  }

  try {
    const payload = JSON.parse(line.slice("SUMMARY_JSON:".length)) as ValidationSummary;
    return {
      generatedFile: payload.generatedFile || fileName,
      generatedAt: payload.generatedAt || new Date().toISOString(),
      rows: Array.isArray(payload.rows) ? payload.rows : [],
      notes: Array.isArray(payload.notes) ? payload.notes : [],
      revenuePanels: Array.isArray(payload.revenuePanels) ? payload.revenuePanels : [],
      revenueTotalCheck: payload.revenueTotalCheck,
      u8ControlCheck: payload.u8ControlCheck
    };
  } catch {
    return {
      generatedFile: fileName,
      generatedAt: new Date().toISOString(),
      rows: [],
      notes: ["Generation finished, but summary json parse failed."]
    };
  }
}

export async function POST(req: Request) {
  const workId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const tmpDir = path.join(os.tmpdir(), "st-report-web-generator", workId);
  await fs.mkdir(tmpDir, { recursive: true });

  try {
    const formData = await req.formData();
    const yearRaw = String(formData.get("year") ?? "").trim();
    const monthRaw = String(formData.get("month") ?? "").trim();
    const revenue = formData.get("revenue");
    const u8 = formData.get("u8");
    const payroll = formData.get("payroll");

    const year = Number(yearRaw);
    const month = Number(monthRaw);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return NextResponse.json({ error: "Invalid year. Use 2000-2100." }, { status: 400 });
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return NextResponse.json({ error: "Invalid month. Use 1-12." }, { status: 400 });
    }

    if (!(revenue instanceof File) || !(u8 instanceof File) || !(payroll instanceof File)) {
      return NextResponse.json({ error: "Please upload all 3 required files." }, { status: 400 });
    }

    const revenuePath = path.join(tmpDir, normalizeFileName(revenue.name || "revenue.xlsx"));
    const u8Path = path.join(tmpDir, normalizeFileName(u8.name || "u8.xlsx"));
    const payrollPath = path.join(tmpDir, normalizeFileName(payroll.name || "payroll.xlsx"));
    const outputPath = path.join(tmpDir, `${year}-${String(month).padStart(2, "0")}-dept-settlement.xlsx`);

    await saveUpload(revenue, revenuePath);
    await saveUpload(u8, u8Path);
    await saveUpload(payroll, payrollPath);

    const webAppRoot = process.cwd();
    const projectRoot = path.resolve(webAppRoot, "..");
    const workspaceRoot = path.resolve(projectRoot, "..");
    const scriptsDir = path.join(projectRoot, "core", "scripts");
    const builderScript = path.join(scriptsDir, "build_dept_monthly_from_files.py");

    const templateCandidates = FILE_TEMPLATE_CANDIDATES.map((name) => path.join(workspaceRoot, DIR_GENERATED, name));
    const resolvedTemplateCandidates = await Promise.all(
      templateCandidates.map(async (candidate) => ((await exists(candidate)) ? candidate : ""))
    );
    const templatePath = resolvedTemplateCandidates.find(Boolean) || templateCandidates[0];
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
      { label: "builder script", value: builderScript },
      { label: "template workbook", value: templatePath },
      { label: "account mapping", value: accountMappingPath },
      { label: "entity mapping", value: entityMappingPath }
    ];
    const missing: string[] = [];
    for (const item of requiredPaths) {
      if (!item.value || !(await exists(item.value))) missing.push(item.label);
    }
    if (missing.length) {
      const isEntityOnlyMissing = missing.length === 1 && missing[0] === "entity mapping";
      if (isEntityOnlyMissing) {
        return NextResponse.json(
          {
            error:
              "Missing required files: entity mapping. \u8bf7\u63d0\u4f9b\u6b63\u5f0f\u6620\u5c04\u6587\u4ef6 web\u7248\u751f\u6210\u5668/core/config/entity_mapping.yaml\uff08\u793a\u4f8b\u6587\u4ef6\u4e0d\u7528\u4e8e\u751f\u4ea7\u8ba1\u7b97\uff09\u3002"
          },
          { status: 500 }
        );
      }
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
      outputPath,
      "--summary-json"
    ];

    const stdout = await runPythonScript(builderScript, scriptArgs, scriptsDir);

    const output = await fs.readFile(outputPath);
    const fileName = path.basename(outputPath);
    const summary = parseSummaryFromStdout(stdout, fileName);

    return new NextResponse(output, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "X-Output-Filename": fileName,
        "X-Validation-Summary": encodeURIComponent(JSON.stringify(summary))
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("No module named 'yaml'") || message.includes('No module named "yaml"')) {
      return NextResponse.json(
        {
          error:
            "当前三文件完整生成依赖 Python 包 PyYAML，但本机当前解释器缺少该依赖。你可以先只上传“发布额成本明细”做单文件收入预校；完整生成请切换到已安装 PyYAML 的 Python（或设置 PYTHON_BIN 指向该解释器）。"
        },
        { status: 500 }
      );
    }
    return NextResponse.json({ error: `Generation failed: ${message}` }, { status: 500 });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
