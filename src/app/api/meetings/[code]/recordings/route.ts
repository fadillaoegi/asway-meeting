import { container, ownerToken, respond } from "../../../_lib/http";

export function GET(request: Request, { params }: RouteContext<"/api/meetings/[code]/recordings">) {
  return respond(async () => container().recordings.list((await params).code, ownerToken(request)));
}
