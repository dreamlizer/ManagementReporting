import { NextResponse } from "next/server";
import { readDashboardHistory } from "../../_shared/history-store";
import { jsonError } from "../../_shared/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return jsonError("Invalid dashboard history request.", 400);

  const result = await readDashboardHistory(id);
  if (!result) return jsonError("历史管理看板不存在，可能已被删除。", 404);
  return NextResponse.json({ record: result.manifest, dashboard: result.summary });
}

