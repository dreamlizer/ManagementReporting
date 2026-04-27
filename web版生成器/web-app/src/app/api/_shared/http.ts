import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextResponse } from "next/server";

const TEMP_ROOT = "st-report-web-generator";
const ENCODED_JSON_HEADER_CHUNK_SIZE = 2800;

type ParsedValue<T> = {
  ok: true;
  value: T;
};

type ParsedError = {
  ok: false;
  response: NextResponse;
};

export type ParsedResult<T> = ParsedValue<T> | ParsedError;

export function jsonError(error: string, status = 500): NextResponse {
  return NextResponse.json({ error }, { status });
}

export function createWorkbookResponse(body: BodyInit, fileName: string, headers: Record<string, string> = {}): NextResponse {
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "X-Output-Filename": encodeURIComponent(fileName),
      ...headers
    }
  });
}

export function createEncodedJsonHeaders(headerName: string, payload: unknown): Record<string, string> {
  const encoded = encodeURIComponent(JSON.stringify(payload));
  if (encoded.length <= ENCODED_JSON_HEADER_CHUNK_SIZE) {
    return { [headerName]: encoded };
  }

  const count = Math.ceil(encoded.length / ENCODED_JSON_HEADER_CHUNK_SIZE);
  const chunks: Record<string, string> = { [`${headerName}-Chunk-Count`]: String(count) };
  for (let index = 0; index < count; index += 1) {
    chunks[`${headerName}-Chunk-${index}`] = encoded.slice(
      index * ENCODED_JSON_HEADER_CHUNK_SIZE,
      (index + 1) * ENCODED_JSON_HEADER_CHUNK_SIZE
    );
  }
  return chunks;
}

export async function createTempWorkDir(prefix: string): Promise<string> {
  const workId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const tmpDir = path.join(os.tmpdir(), TEMP_ROOT, `${prefix}-${workId}`);
  await fs.mkdir(tmpDir, { recursive: true });
  return tmpDir;
}

export async function cleanupTempDir(tmpDir: string): Promise<void> {
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
}

export function parseYear(formData: FormData): ParsedResult<number> {
  const raw = String(formData.get("year") ?? "").trim();
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 2000 || value > 2100) {
    return { ok: false, response: jsonError("Invalid year. Use 2000-2100.", 400) };
  }
  return { ok: true, value };
}

export function parseMonth(formData: FormData): ParsedResult<number> {
  const raw = String(formData.get("month") ?? "").trim();
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 12) {
    return { ok: false, response: jsonError("Invalid month. Use 1-12.", 400) };
  }
  return { ok: true, value };
}

export function parseYearMonth(formData: FormData): ParsedResult<{ year: number; month: number }> {
  const year = parseYear(formData);
  if (!year.ok) return year;

  const month = parseMonth(formData);
  if (!month.ok) return month;

  return { ok: true, value: { year: year.value, month: month.value } };
}
