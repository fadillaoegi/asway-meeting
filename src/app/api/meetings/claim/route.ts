import { claimMeetingsSchema } from "@/contracts";
import { account, body, container, respond } from "../../_lib/http";

/** Memindahkan rapat dari sebelum ada login ke akun pembuatnya. */
export function POST(request: Request) {
  return respond(async () => {
    const { id } = await account(request);
    await container().meetings.claim(id, (await body(request, claimMeetingsSchema)).meetings);
  });
}
