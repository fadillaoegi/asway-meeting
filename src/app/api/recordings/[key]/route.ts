import { container, respond } from "../../_lib/http";

/** Untuk siapa pun yang memegang link yang dibagikan pemilik rapat. */
export function GET(_request: Request, { params }: RouteContext<"/api/recordings/[key]">) {
  return respond(async () => container().recordings.shared((await params).key));
}
