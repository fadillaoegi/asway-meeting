import { container, respond } from "../../_lib/http";

type Context = RouteContext<"/api/backgrounds/[id]">;

export function GET(_request: Request, { params }: Context) {
  return respond(async () => {
    const { type, bytes } = await container().backgrounds.read((await params).id);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": type,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => container().backgrounds.delete((await params).id));
}
