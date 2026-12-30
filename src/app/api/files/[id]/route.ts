import { container, respond } from "../../_lib/http";

export function GET(_request: Request, { params }: RouteContext<"/api/files/[id]">) {
  return respond(async () => {
    const { file, bytes } = await container().files.download((await params).id);
    // Selalu diunduh, tidak pernah dirender, agar lampiran HTML/SVG tidak bisa menjalankan skrip.
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
      },
    });
  });
}
