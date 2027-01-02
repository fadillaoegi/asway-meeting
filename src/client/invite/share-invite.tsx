"use client";

import { Check, Copy, Mail, MessageCircle, Share2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { type Invitable, invitationText, inviteLink } from "@/client/format";
import { t } from "@/client/i18n";
import { Button } from "@/client/ui";

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="quiet"
      className="shrink-0"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? t("Tersalin") : label}
    </Button>
  );
}

export function LinkButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex h-10 items-center gap-2 rounded-lg border border-line px-4 text-sm font-medium hover:bg-paper"
    >
      {children}
    </a>
  );
}

/** Link rapat yang bisa diklik, disalin, atau langsung dikirim. */
export function ShareInvite({ meeting, children }: { meeting: Invitable; children?: ReactNode }) {
  const link = inviteLink(meeting.code, meeting.passcode, meeting.e2eeKey);
  const text = invitationText(meeting);
  // Teksnya lewat server WhatsApp sebagai bagian URL, jadi kunci enkripsi tidak disertakan.
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(invitationText({ ...meeting, e2eeKey: undefined }))}`;
  const email = `mailto:?subject=${encodeURIComponent(meeting.topic)}&body=${encodeURIComponent(text)}`;
  const local = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  return (
    <section aria-label={t("Bagikan link rapat")}>
      <div className="flex items-center gap-3 rounded-xl border border-line py-2 pr-2 pl-4">
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          title={link}
          className="min-w-0 flex-1 truncate text-sm font-medium text-brand hover:underline"
        >
          {link}
        </a>
        <CopyButton text={link} label={t("Salin link")} />
      </div>
      {local && (
        <p className="mt-2 text-xs text-muted">
          {t("Link ini hanya terbuka di komputer ini, karena aplikasinya masih berjalan di localhost.")}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <LinkButton href={whatsapp}>
          <MessageCircle className="size-4" /> WhatsApp
        </LinkButton>
        <LinkButton href={email}>
          <Mail className="size-4" /> {t("Email")}
        </LinkButton>
        {"share" in navigator && (
          <Button
            variant="quiet"
            // Ditolak bila pengguna menutup menu berbaginya.
            onClick={() => void navigator.share({ title: meeting.topic, text }).catch(() => undefined)}
          >
            <Share2 className="size-4" /> {t("Lainnya||berbagi")}
          </Button>
        )}
        <CopyButton text={text} label={t("Salin undangan")} />
        {children}
      </div>
      {meeting.e2eeKey && (
        <p className="mt-2 text-xs text-muted">
          {t("Kiriman WhatsApp tidak memuat kunci enkripsi. Berikan kuncinya secara terpisah.")}
        </p>
      )}
    </section>
  );
}
