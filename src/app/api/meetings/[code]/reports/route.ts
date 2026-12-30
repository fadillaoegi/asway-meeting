import { account, container, respond } from "../../../_lib/http";

export function GET(request: Request, { params }: RouteContext<"/api/meetings/[code]/reports">) {
  return respond(async () =>
    container().meetings.listReports((await params).code, (await account(request)).id),
  );
}
