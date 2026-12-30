import { updateMeetingSchema } from "@/contracts";
import { body, container, ownerToken, respond } from "../../_lib/http";

type Context = RouteContext<"/api/meetings/[code]">;

export function GET(_request: Request, { params }: Context) {
  return respond(async () => container().meetings.lookup((await params).code));
}

export function PATCH(request: Request, { params }: Context) {
  return respond(async () =>
    container().meetings.update(
      (await params).code,
      ownerToken(request),
      await body(request, updateMeetingSchema),
    ),
  );
}

export function DELETE(request: Request, { params }: Context) {
  return respond(async () =>
    container().meetings.delete((await params).code, ownerToken(request)),
  );
}
