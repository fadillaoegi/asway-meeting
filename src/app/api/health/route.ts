import { connection } from "next/server";
import { container } from "../_lib/http";

/** Dipakai update-vps.sh: versi baru dianggap jalan bila database juga menjawab. */
export async function GET() {
  await connection();
  try {
    await container().checkHealth();
    return Response.json({ ok: true, build: process.env.APP_BUILD });
  } catch (error) {
    console.error("[asway] Pemeriksaan kesehatan gagal:", error);
    return Response.json({ ok: false }, { status: 503 });
  }
}
