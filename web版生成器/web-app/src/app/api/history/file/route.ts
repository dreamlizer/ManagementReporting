import { NextResponse } from "next/server";
import { HistoryKind, readHistorySourceFile } from "../../_shared/history-store";
import { jsonError } from "../../_shared/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseKind(value: string | null): HistoryKind | null {
  if (value === "stage1" || value === "stage2") return value;
  return null;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const kind = parseKind(url.searchParams.get("kind"));
  const id = url.searchParams.get("id");
  const key = url.searchParams.get("key");
  if (!kind || !id || !key) return jsonError("Invalid history file request.", 400);

  const result = await readHistorySourceFile(kind, id, key);
  if (!result) return jsonError("History file not found.", 404);

  return new NextResponse(result.bytes, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(result.file.originalName)}`,
      "X-Original-Filename": encodeURIComponent(result.file.originalName)
    }
  });
}

