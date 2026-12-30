import type { ByteRange } from "@/application/ports";
import { container, respond } from "../../../_lib/http";

/** Beberapa rentang sekaligus tidak didukung; file dikirim utuh, sesuai aturan HTTP. */
function parseRange(header: string | null): ByteRange | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  return { start: match[1] ? Number(match[1]) : null, end: match[2] ? Number(match[2]) : null };
}

/** File rekaman. Rentang byte diperlukan supaya video bisa digeser ke menit mana pun. */
export function GET(request: Request, { params }: RouteContext<"/api/recordings/[key]/[part]">) {
  return respond(async () => {
    const { key, part } = await params;
    const range = parseRange(request.headers.get("range"));
    const { size, start, end, body, name } = await container().recordings.open(key, part, range);
    if (start === null) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    const download = new URL(request.url).searchParams.has("download");
    return new Response(body, {
      status: range ? 206 : 200,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(end - start + 1),
        "Accept-Ranges": "bytes",
        ...(range && { "Content-Range": `bytes ${start}-${end}/${size}` }),
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  });
}
