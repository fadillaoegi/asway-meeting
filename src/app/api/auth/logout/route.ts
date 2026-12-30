import { sessionToken } from "@/server/session-cookie";
import { container, respond, withSession } from "../../_lib/http";

export function POST(request: Request) {
  return respond(async () => {
    await container().accounts.logout(sessionToken(request.headers.get("cookie")));
    return withSession(request, null, "");
  });
}
