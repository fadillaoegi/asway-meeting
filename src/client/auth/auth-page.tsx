"use client";

import Image from "next/image";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { authApi } from "@/client/gateways/auth-api";
import { returnAddress } from "@/client/gateways/identity";
import { t, useLanguage } from "@/client/i18n";
import { usePreferences } from "@/client/preferences";
import { LanguageSelect } from "@/client/settings/language-select";
import { Button, Field, Input } from "@/client/ui";

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  useLanguage();
  const registering = mode === "register";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const account = await (registering
        ? authApi.register({ name, email, password })
        : authApi.login({ email, password }));
      usePreferences.getState().set({ name: account.name });
      window.location.assign(returnAddress());
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-8 px-5 py-10">
      <header>
        <Image src="/asway-mark.png" alt="" width={56} height={56} preload />
        <h1 className="mt-5 text-2xl font-semibold text-balance">
          {registering ? t("Buat akun Asway Meeting") : t("Masuk ke Asway Meeting")}
        </h1>
      </header>

      <form onSubmit={submit} className="flex flex-col gap-5">
        {registering && (
          <Field label={t("Nama")}>
            {(id) => (
              <Input
                id={id}
                required
                autoFocus
                maxLength={64}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
        )}
        <Field label={t("Email")}>
          {(id) => (
            <Input
              id={id}
              type="email"
              required
              autoFocus={!registering}
              maxLength={254}
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Field label="Password" hint={registering ? t("Minimal 8 karakter.") : undefined}>
          {(id) => (
            <Input
              id={id}
              type="password"
              required
              minLength={registering ? 8 : undefined}
              maxLength={128}
              autoComplete={registering ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit" className="h-12 text-base" disabled={busy}>
          {busy ? t("Memproses…") : registering ? t("Buat akun") : t("Masuk||akun")}
        </Button>
      </form>

      <footer className="flex flex-col gap-4 text-sm text-muted">
        <p>
          {registering ? t("Sudah punya akun?") : t("Belum punya akun?")}{" "}
          <Link href={registering ? "/login" : "/register"} className="font-medium text-brand hover:underline">
            {registering ? t("Masuk||akun") : t("Buat akun")}
          </Link>
        </p>
        <a href={returnAddress()} className="font-medium text-brand hover:underline">
          {t("Bergabung tanpa akun")}
        </a>
        <LanguageSelect aria-label={t("Bahasa")} />
      </footer>
    </main>
  );
}
