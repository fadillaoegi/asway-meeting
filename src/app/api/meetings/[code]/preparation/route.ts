import { preparationSchema } from "@/contracts";
import { account, body, container, respond } from "../../../_lib/http";

type Context = RouteContext<"/api/meetings/[code]/preparation">;

export function GET(request: Request, { params }: Context) {
  return respond(async () =>
    container().meetings.preparation((await params).code, (await account(request)).id),
  );
}

export function PUT(request: Request, { params }: Context) {
  return respond(async () =>
    container().meetings.prepare(
      (await params).code,
      (await account(request)).id,
      await body(request, preparationSchema.partial()),
    ),
  );
}
