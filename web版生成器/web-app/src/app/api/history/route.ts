import { NextResponse } from "next/server";
import { archiveHistory, deleteHistory, HistoryKind, HistoryListScope, listHistory, restoreHistory } from "../_shared/history-store";
import { jsonError } from "../_shared/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseKind(value: string | null): HistoryKind | null {
  if (value === "stage1" || value === "stage2" || value === "dashboard") return value;
  return null;
}

function parseScope(value: string | null): HistoryListScope {
  if (value === "archived" || value === "all") return value;
  return "active";
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const kind = parseKind(url.searchParams.get("kind"));
  if (!kind) return jsonError("历史记录类型不正确。请重新打开历史记录窗口后再试。", 400);

  const records = await listHistory(kind, parseScope(url.searchParams.get("scope")));
  return NextResponse.json({ records });
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const kind = parseKind(url.searchParams.get("kind"));
  const id = url.searchParams.get("id");
  if (!kind || !id) return jsonError("历史记录操作信息不完整。请刷新页面后再试。", 400);

  if (url.searchParams.get("permanent") === "1") {
    const deleted = await deleteHistory(kind, id);
    if (!deleted) return jsonError("这条历史记录不存在，可能已经被清理。", 404);
    return NextResponse.json({ ok: true });
  }

  const archived = await archiveHistory(kind, id);
  if (!archived) return jsonError("这条历史记录不存在，可能已经被清理。", 404);
  return NextResponse.json({ ok: true, record: archived });
}

export async function PATCH(req: Request) {
  const url = new URL(req.url);
  const kind = parseKind(url.searchParams.get("kind"));
  const id = url.searchParams.get("id");
  if (!kind || !id) return jsonError("历史记录操作信息不完整。请刷新页面后再试。", 400);

  const body = (await req.json().catch(() => null)) as { action?: string } | null;
  if (body?.action === "restore") {
    const restored = await restoreHistory(kind, id);
    if (!restored) return jsonError("这条历史记录不存在，可能已经被清理。", 404);
    return NextResponse.json({ ok: true, record: restored });
  }

  if (body?.action === "archive") {
    const archived = await archiveHistory(kind, id);
    if (!archived) return jsonError("这条历史记录不存在，可能已经被清理。", 404);
    return NextResponse.json({ ok: true, record: archived });
  }

  if (body?.action === "delete") {
    const deleted = await deleteHistory(kind, id);
    if (!deleted) return jsonError("这条历史记录不存在，可能已经被清理。", 404);
    return NextResponse.json({ ok: true });
  }

  return jsonError("不支持这个历史记录操作。", 400);
}
