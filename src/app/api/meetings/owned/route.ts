import { ownedMeetingsSchema } from "@/contracts";
import { body, container, respond } from "../../_lib/http";

export function POST(request: Request) {
  return respond(async () => {
    const { meetings } = await body(request, ownedMeetingsSchema);
    return container().meetings.listOwned(meetings);
  });
}
