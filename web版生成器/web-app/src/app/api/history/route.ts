import { NextResponse } from "next/server";
import { deleteHistory, HistoryKind, listHistory } from "../_shared/history-store";
import { jsonError } from "../_shared/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseKind(value: string | null): HistoryKind | null {
  if (value === "stage1" || value === "stage2" || value === "dashboard") return value;
  return null;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const kind = parseKind(url.searchParams.get("kind"));
  if (!kind) return jsonError("Invalid history kind.", 400);

  const records = await listHistory(kind);
  return NextResponse.json({ records });
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const kind = parseKind(url.searchParams.get("kind"));
  const id = url.searchParams.get("id");
  if (!kind || !id) return jsonError("Invalid history delete request.", 400);

  const deleted = await deleteHistory(kind, id);
  if (!deleted) return jsonError("History record not found.", 404);
  return NextResponse.json({ ok: true });
}

