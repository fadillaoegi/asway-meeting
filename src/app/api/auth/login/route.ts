import { loginSchema } from "@/contracts";
import { body, container, respond, signedInResponse } from "../../_lib/http";

export function POST(request: Request) {
  return respond(async () =>
    signedInResponse(request, await container().accounts.login(await body(request, loginSchema))),
  );
}
