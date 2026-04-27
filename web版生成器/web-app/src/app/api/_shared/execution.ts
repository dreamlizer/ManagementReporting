import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { getPythonCommands, type PythonCommand } from "./python";

const PYTHON_COMMANDS: PythonCommand[] = getPythonCommands();
const SUMMARY_JSON_PREFIX = "SUMMARY_JSON:";
const ENTITY_MAPPING_PROJECT_PATH = path.join("core", "config", "entity_mapping.yaml");

export const ENTITY_MAPPING_DISPLAY_PATH = `web版生成器/${ENTITY_MAPPING_PROJECT_PATH.replace(/\\/g, "/")}`;
export const ENTITY_MAPPING_MISSING_ERROR =
  `部门映射配置缺失：请先补齐正式映射文件 ${ENTITY_MAPPING_DISPLAY_PATH}，再重新生成。` +
  "系统不会自动使用 workbuddy code 的旧配置，以免财务口径漂移；示例文件不用于生产计算。";

export type RequiredPath = {
  label: string;
  value: string;
};

export function normalizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
}

export function isUploadedFile(value: FormDataEntryValue | null): value is File {
  return value instanceof File && value.size > 0 && Boolean(value.name);
}

export async function saveUpload(file: File, filePath: string): Promise<void> {
  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(filePath, buffer);
}

export async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function firstExisting(paths: string[]): Promise<string> {
  for (const candidate of paths) {
    if (await exists(candidate)) return candidate;
  }
  return "";
}

export async function missingRequiredPaths(paths: RequiredPath[]): Promise<string[]> {
  const missing: string[] = [];
  for (const item of paths) {
    if (!item.value || !(await exists(item.value))) missing.push(item.label);
  }
  return missing;
}

export function getProjectPaths() {
  const webAppRoot = process.cwd();
  const projectRoot = path.resolve(webAppRoot, "..");
  const workspaceRoot = path.resolve(projectRoot, "..");
  const scriptsDir = path.join(projectRoot, "core", "scripts");
  return { webAppRoot, projectRoot, workspaceRoot, scriptsDir };
}

export function getEntityMappingPath(projectRoot: string): string {
  return path.join(projectRoot, ENTITY_MAPPING_PROJECT_PATH);
}

export async function runPythonScript(
  scriptPath: string,
  scriptArgs: string[],
  cwd: string,
  options: { timeoutMs?: number } = {}
): Promise<string> {
  let lastError = "";

  for (const command of PYTHON_COMMANDS) {
    const args = [...(command.prefixArgs ?? []), scriptPath, ...scriptArgs];
    const result = await new Promise<{ ok: boolean; stdout: string; stderr: string; code: number }>((resolve) => {
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      const child = spawn(command.bin, args, {
        cwd,
        env: {
          ...process.env,
          PYTHONIOENCODING: "utf-8",
          PYTHONUTF8: "1"
        }
      });

      let settled = false;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const finish = (payload: { ok: boolean; stdout: string; stderr: string; code: number }) => {
        if (settled) return;
        settled = true;
        if (timeoutId) clearTimeout(timeoutId);
        resolve(payload);
      };

      if (options.timeoutMs) {
        timeoutId = setTimeout(() => {
          const stdout = Buffer.concat(stdoutChunks).toString("utf8");
          const stderr = Buffer.concat(stderrChunks).toString("utf8");
          child.kill();
          finish({
            ok: false,
            stdout,
            stderr: `${stderr}\nTimed out after ${Math.round(options.timeoutMs! / 1000)} seconds.`,
            code: -1
          });
        }, options.timeoutMs);
      }

      child.stdout.on("data", (chunk) => {
        stdoutChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      child.stderr.on("data", (chunk) => {
        stderrChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      child.on("error", (error) => {
        const stdout = Buffer.concat(stdoutChunks).toString("utf8");
        const stderr = Buffer.concat(stderrChunks).toString("utf8");
        finish({ ok: false, stdout, stderr: `${stderr}\n${error.message}`, code: -1 });
      });
      child.on("close", (code) => {
        const stdout = Buffer.concat(stdoutChunks).toString("utf8");
        const stderr = Buffer.concat(stderrChunks).toString("utf8");
        finish({ ok: code === 0, stdout, stderr, code: code ?? -1 });
      });
    });

    if (result.ok) return result.stdout;
    lastError = `Python command ${command.bin} failed (exit ${result.code}).\n${result.stderr || result.stdout}`;
  }

  throw new Error(lastError || "No available Python runtime.");
}

export function parseSummaryJson<T>(stdout: string): T | null {
  const line = stdout
    .split(/\r?\n/)
    .filter((item) => item.startsWith(SUMMARY_JSON_PREFIX))
    .at(-1);
  if (!line) return null;

  try {
    return JSON.parse(line.slice(SUMMARY_JSON_PREFIX.length)) as T;
  } catch {
    return null;
  }
}
