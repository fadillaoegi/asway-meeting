import { connection } from "next/server";
import { respond, visitor } from "../../_lib/http";

/** Akun yang sedang masuk, atau null. */
export async function GET(request: Request) {
  await connection();
  return respond(() => visitor(request));
}
