const NAME = "asway_session";

export function sessionToken(cookies: string | null | undefined): string | undefined {
  return cookies
    ?.split(";")
    .map((pair) => pair.trim())
    .find((pair) => pair.startsWith(`${NAME}=`))
    ?.slice(NAME.length + 1);
}

/** `token` kosong menghapus cookienya. Lax: situs lain tidak bisa memakainya untuk mengirim perintah. */
export function sessionCookie(token: string, { days, secure }: { days: number; secure: boolean }): string {
  const age = token ? days * 24 * 60 * 60 : 0;
  return `${NAME}=${token}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}
