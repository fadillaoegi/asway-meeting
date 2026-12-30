import { connection } from "next/server";
import { createMeetingSchema } from "@/contracts";
import { account, body, container, respond } from "../_lib/http";

export async function GET(request: Request) {
  await connection();
  return respond(async () => container().meetings.listOwned((await account(request)).id));
}

export function POST(request: Request) {
  return respond(async () => {
    const { id } = await account(request);
    return container().meetings.create(id, await body(request, createMeetingSchema));
  });
}
