import type { z } from "zod";
import { DomainError, type DomainErrorCode, isDomainError } from "@/domain/shared/domain-error";
import { registeredContainer } from "@/server/container";

const STATUS: Record<DomainErrorCode, number> = {
  not_found: 404,
  forbidden: 403,
  invalid: 400,
  wrong_passcode: 403,
  locked: 403,
  removed: 403,
  full: 409,
  share_busy: 409,
};

export function container() {
  const instance = registeredContainer();
  if (!instance) throw new Error("Jalankan aplikasi lewat server.ts (pnpm run dev / pnpm start).");
  return instance;
}

export function ownerToken(request: Request): string | undefined {
  return request.headers.get("x-owner-token") ?? undefined;
}

export async function body<S extends z.ZodType>(request: Request, schema: S): Promise<z.output<S>> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new DomainError("invalid", "Data yang dikirim tidak valid.");
  return parsed.data;
}

export async function respond(task: () => Promise<unknown>): Promise<Response> {
  try {
    const result = await task();
    if (result instanceof Response) return result;
    return Response.json(result ?? null);
  } catch (error) {
    if (isDomainError(error)) {
      return Response.json(
        { code: error.code, message: error.message },
        { status: STATUS[error.code] },
      );
    }
    console.error("[asway] API gagal:", error);
    return Response.json(
      { code: "internal", message: "Terjadi kesalahan di server." },
      { status: 500 },
    );
  }
}
