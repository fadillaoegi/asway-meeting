import { MAX_FILE_BYTES } from "@/contracts";
import { DomainError } from "@/domain/shared/domain-error";
import { container, respond } from "../../../_lib/http";

const MULTIPART_OVERHEAD = 4096;

export function POST(request: Request, { params }: RouteContext<"/api/meetings/[code]/files">) {
  return respond(async () => {
    if (Number(request.headers.get("content-length")) > MAX_FILE_BYTES + MULTIPART_OVERHEAD) {
      throw new DomainError("invalid", `Ukuran file maksimal ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
    }
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) throw new DomainError("invalid", "File tidak ditemukan.");
    return container().files.upload((await params).code, request.headers.get("x-tab-id"), {
      name: file.name,
      type: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
  });
}
