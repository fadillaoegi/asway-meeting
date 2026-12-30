import { shareRecordingSchema } from "@/contracts";
import { body, container, ownerToken, respond } from "../../../../_lib/http";

type Context = RouteContext<"/api/meetings/[code]/recordings/[id]">;

export function PATCH(request: Request, { params }: Context) {
  return respond(async () => {
    const { code, id } = await params;
    const { shared } = await body(request, shareRecordingSchema);
    await container().recordings.share(code, ownerToken(request), id, shared);
  });
}

export function DELETE(request: Request, { params }: Context) {
  return respond(async () => {
    const { code, id } = await params;
    await container().recordings.delete(code, ownerToken(request), id);
  });
}
