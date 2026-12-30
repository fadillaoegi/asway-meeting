import { registerSchema } from "@/contracts";
import { body, container, respond, signedInResponse } from "../../_lib/http";

export function POST(request: Request) {
  return respond(async () =>
    signedInResponse(request, await container().accounts.register(await body(request, registerSchema))),
  );
}
