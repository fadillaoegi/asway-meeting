"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { formatCode } from "@/client/format";
import type { CloseReason } from "@/contracts";
import { isKey, keyFor, normalizeKey } from "@/client/gateways/e2ee";
import { msg, t, translate, useLanguage } from "@/client/i18n";
import { Prejoin } from "@/client/prejoin/prejoin";
import { Button } from "@/client/ui";
import { MeetingProvider, useController, useMeeting } from "./context";
import { MeetingController } from "./controller";
import { MeetingRoom } from "./room";

export default function MeetingApp() {
  useLanguage();
  const { code } = useParams<{ code: string }>();
  const passcode = useSearchParams().get("pwd") ?? "";
  const [controller] = useState(() => new MeetingController());

  useEffect(() => () => controller.dispose(), [controller]);

  return (
    <MeetingProvider controller={controller}>
      <Screen code={code} passcode={passcode} />
    </MeetingProvider>
  );
}

/** Dari link undangan, atau dari browser ini bila rapatnya dibuat di sini. */
function invitedKey(code: string) {
  const key = normalizeKey(new URLSearchParams(window.location.hash.slice(1)).get("key") ?? "");
  return isKey(key) ? key : keyFor(code);
}

function Screen({ code, passcode }: { code: string; passcode: string }) {
  const controller = useController();
  const phase = useMeeting((s) => s.phase);
  // Prejoin tetap terpasang saat menyambung agar pesan kesalahannya punya tempat.
  if (phase === "prejoin" || phase === "connecting") {
    return (
      <Prejoin
        code={code}
        initialPasscode={passcode}
        initialKey={invitedKey(code)}
        onJoin={(value, key) => controller.join(code, value, key)}
      />
    );
  }
  if (phase === "lobby") return <Lobby />;
  if (phase === "live") return <MeetingRoom />;
  return <Closed />;
}

function Lobby() {
  const controller = useController();
  const { view, waitingMessages, reconnecting } = useMeeting(({ view, waitingMessages, reconnecting }) => ({
    view,
    waitingMessages,
    reconnecting,
  }));
  const waitingForHost = view?.status === "waiting_host";
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-md">
        <h1 className="text-2xl font-semibold text-balance">
          {waitingForHost ? t("Menunggu host memulai rapat") : t("Host akan segera mengizinkan Anda masuk")}
        </h1>
        <p className="mt-3 text-muted">
          {view?.topic}
          <br />
          Meeting ID {formatCode(view?.code ?? "")}
        </p>
        {waitingMessages.length > 0 && (
          <ul aria-label={t("Pesan dari host")} className="mt-6 space-y-2 text-left text-sm">
            {waitingMessages.map((text, index) => (
              <li key={index} className="rounded-xl bg-brand-soft px-4 py-3">
                <span className="block text-xs text-brand-strong">{t("Pesan dari host")}</span>
                {text}
              </li>
            ))}
          </ul>
        )}
        {reconnecting && <p className="mt-6 text-sm text-danger">{t("Menyambung ulang…")}</p>}
        <Button variant="quiet" className="mt-8" onClick={() => controller.leave()}>
          {t("Keluar")}
        </Button>
      </div>
    </main>
  );
}

const CLOSED: Record<CloseReason, string> = {
  left: msg("Anda keluar dari rapat"),
  removed: msg("Host mengeluarkan Anda dari rapat"),
  denied: msg("Host tidak mengizinkan Anda masuk"),
  ended: msg("Rapat telah diakhiri"),
  timeout: msg("Koneksi Anda terputus terlalu lama"),
  time_limit: msg("Batas waktu rapat sudah habis"),
  superseded: msg("Anda membuka rapat ini di tempat lain"),
};

function Closed() {
  const { closeReason, error } = useMeeting(({ closeReason, error }) => ({ closeReason, error }));
  const router = useRouter();
  const canRejoin = closeReason !== "removed";
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-md">
        <h1 className="text-2xl font-semibold text-balance">
          {error ?? translate(CLOSED[closeReason ?? "left"])}
        </h1>
        <div className="mt-8 flex justify-center gap-3">
          {canRejoin && (
            <Button variant="quiet" onClick={() => window.location.reload()}>
              {t("Masuk lagi")}
            </Button>
          )}
          <Button onClick={() => router.push("/")}>{t("Ke beranda")}</Button>
        </div>
      </div>
    </main>
  );
}
