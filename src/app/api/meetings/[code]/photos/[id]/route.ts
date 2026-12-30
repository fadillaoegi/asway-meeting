import { container, respond } from "../../../../_lib/http";

/** Id-nya acak dan hanya dikirim ke orang di rapat yang sama. */
export function GET(_request: Request, { params }: RouteContext<"/api/meetings/[code]/photos/[id]">) {
  return respond(async () => {
    const { code, id } = await params;
    return new Response(Buffer.from(container().files.photo(code, id), "base64"), {
      headers: {
        "Content-Type": "image/jpeg",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=86400, immutable",
      },
    });
  });
}
