import { createMeetingSchema } from "@/contracts";
import { body, container, respond } from "../_lib/http";

export function POST(request: Request) {
  return respond(async () =>
    container().meetings.create(await body(request, createMeetingSchema)),
  );
}
