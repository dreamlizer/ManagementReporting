import { NextResponse } from "next/server";
import { readDashboardHistory } from "../../_shared/history-store";
import { jsonError } from "../../_shared/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return jsonError("管理看板历史记录信息不完整。请重新打开历史记录后再试。", 400);

  const result = await readDashboardHistory(id);
  if (!result) return jsonError("这份历史管理看板不存在，可能已经被归档清理或移动。", 404);
  return NextResponse.json({ record: result.manifest, dashboard: result.summary });
}
