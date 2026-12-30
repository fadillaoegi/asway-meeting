import { MAX_BACKGROUND_VIDEO_BYTES } from "@/contracts";
import { DomainError } from "@/domain/shared/domain-error";
import { container, respond } from "../_lib/http";

/** Isi permintaannya langsung berupa filenya: gambar JPEG atau video. */
export function POST(request: Request) {
  return respond(async () => {
    const size = Number(request.headers.get("content-length"));
    if (!size || size > MAX_BACKGROUND_VIDEO_BYTES) {
      throw new DomainError("invalid", `Ukuran file maksimal ${MAX_BACKGROUND_VIDEO_BYTES / 1024 / 1024} MB.`);
    }
    return container().backgrounds.upload(new Uint8Array(await request.arrayBuffer()));
  });
}
