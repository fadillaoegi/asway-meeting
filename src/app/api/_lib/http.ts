import type { z } from "zod";
import { LOGIN_DAYS, type SignedIn } from "@/application/use-cases/accounts";
import type { AccountView } from "@/contracts";
import { DomainError, type DomainErrorCode, isDomainError } from "@/domain/shared/domain-error";
import { registeredContainer } from "@/server/container";
import { sessionCookie, sessionToken } from "@/server/session-cookie";

const STATUS: Record<DomainErrorCode, number> = {
  not_found: 404,
  unauthenticated: 401,
  forbidden: 403,
  invalid: 400,
  wrong_passcode: 403,
  locked: 403,
  removed: 403,
  full: 409,
  share_busy: 409,
  too_many: 429,
};

export function container() {
  const instance = registeredContainer();
  if (!instance) throw new Error("Jalankan aplikasi lewat server.ts (pnpm run dev / pnpm start).");
  return instance;
}

/** Akun yang sedang masuk, atau null untuk tamu. */
export const visitor = (request: Request): Promise<AccountView | null> =>
  container().accounts.current(sessionToken(request.headers.get("cookie")));

/** Untuk yang hanya boleh dilakukan setelah masuk. */
export async function account(request: Request): Promise<AccountView> {
  const current = await visitor(request);
  if (!current) throw new DomainError("unauthenticated", "Masuk dulu untuk membuat dan mengelola rapat.");
  return current;
}

export function withSession(request: Request, data: unknown, token: string): Response {
  // Di belakang proxy, permintaan sampai sebagai HTTP; proxynya yang memberi tahu alamat aslinya.
  const protocol = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol;
  const cookie = sessionCookie(token, { days: LOGIN_DAYS, secure: protocol.startsWith("https") });
  return Response.json(data, { headers: { "Set-Cookie": cookie } });
}

export const signedInResponse = (request: Request, { account, token }: SignedIn) =>
  withSession(request, account, token);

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
