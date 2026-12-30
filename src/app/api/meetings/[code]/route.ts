import { updateMeetingSchema } from "@/contracts";
import { account, body, container, respond, visitor } from "../../_lib/http";

type Context = RouteContext<"/api/meetings/[code]">;

export function GET(request: Request, { params }: Context) {
  return respond(async () => {
    const viewer = await visitor(request);
    return container().meetings.lookup((await params).code, viewer?.id ?? null);
  });
}

export function PATCH(request: Request, { params }: Context) {
  return respond(async () =>
    container().meetings.update(
      (await params).code,
      (await account(request)).id,
      await body(request, updateMeetingSchema),
    ),
  );
}

export function DELETE(request: Request, { params }: Context) {
  return respond(async () =>
    container().meetings.delete((await params).code, (await account(request)).id),
  );
}
