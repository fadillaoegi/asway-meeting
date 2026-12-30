import { preparationSchema } from "@/contracts";
import { body, container, ownerToken, respond } from "../../../_lib/http";

type Context = RouteContext<"/api/meetings/[code]/preparation">;

export function GET(request: Request, { params }: Context) {
  return respond(async () =>
    container().meetings.preparation((await params).code, ownerToken(request)),
  );
}

export function PUT(request: Request, { params }: Context) {
  return respond(async () =>
    container().meetings.prepare(
      (await params).code,
      ownerToken(request),
      await body(request, preparationSchema.partial()),
    ),
  );
}
