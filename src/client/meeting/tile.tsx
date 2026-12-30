"use client";

import { Hand, MicOff, MoreHorizontal, Pin, Star } from "lucide-react";
import { type CSSProperties, type RefObject, useEffect, useRef, useState } from "react";
import type { Feedback, ParticipantView } from "@/contracts";
import { cutoutStudio } from "@/client/gateways/person-cutout";
import type { TrackKind } from "@/client/gateways/media-room";
import { msg, t, translate } from "@/client/i18n";
import { participantPhoto } from "@/client/photo";
import { usePreferences } from "@/client/preferences";
import { Avatar, cx } from "@/client/ui";
import { useController, useMeeting, useView } from "./context";
import { ParticipantMenu } from "./participant-menu";

export const FEEDBACK: Record<Feedback, { icon: string; label: string }> = {
  yes: { icon: "✅", label: msg("Ya") },
  no: { icon: "❌", label: msg("Tidak") },
  slower: { icon: "⏪", label: msg("Lebih pelan") },
  faster: { icon: "⏩", label: msg("Lebih cepat") },
};

/** Menempelkan track video peserta ke elemen <video>; false bila tidak ada video. */
export function useVideoTrack(participantId: string | null, kind: TrackKind) {
  const controller = useController();
  const ref = useRef<HTMLVideoElement>(null);
  const track = useMeeting((s) =>
    s.mediaVersion >= 0 && participantId ? controller.media.videoTrack(participantId, kind) : null,
  );
  useEffect(() => {
    const element = ref.current;
    if (!track || !element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);
  return { ref, active: track !== null };
}

/** Video tanpa latar; `ready` false selama model belum siap atau tidak bisa dipakai. */
function useCutout(video: RefObject<HTMLVideoElement | null>, enabled: boolean) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const stop = cutoutStudio().add(video.current!, ref.current!, () => setReady(true));
    return () => {
      stop();
      setReady(false);
    };
  }, [video, enabled]);
  return { ref, ready: enabled && ready };
}

export function Tile({
  participant,
  style,
  className,
  compact,
  cutout = false,
}: {
  participant: ParticipantView;
  style?: CSSProperties;
  className?: string;
  compact?: boolean;
  /** Hanya orangnya yang tampil, tanpa latar dan bingkai. */
  cutout?: boolean;
}) {
  const { code, selfId } = useView();
  const isSelf = participant.id === selfId;
  const mirror = usePreferences((s) => s.mirror);
  const { ref, active } = useVideoTrack(participant.id, "cam");
  // Avatar bukan gambar orang, jadi tidak dikenali model dan tetap tampil di dalam bingkai.
  const { ref: cutoutRef, ready: cutoutReady } = useCutout(ref, cutout && active && !participant.avatar);
  // Di ruangan bersama, yang tanpa video cukup tampil sebagai inisialnya.
  const framed = !cutout || (active && !cutoutReady);
  const speaking = useMeeting((s) => s.speaking.includes(participant.id));
  const reaction = useMeeting((s) => s.reactions.find((r) => r.participantId === participant.id));
  const pinned = useMeeting((s) => s.pinned.includes(participant.id));
  const spotlighted = useMeeting((s) => s.view!.spotlight.includes(participant.id));

  return (
    <div
      data-testid="tile"
      data-participant={participant.name}
      style={style}
      className={cx(
        "group relative grid place-items-center text-white",
        framed && "overflow-hidden rounded-xl bg-tile",
        framed && className,
      )}
    >
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        className={cx(
          "absolute inset-0 size-full object-cover",
          isSelf && mirror && "-scale-x-100",
          !active && "hidden",
          // Tetap dianggap terlihat, supaya LiveKit terus mengirim gambarnya.
          cutoutReady && "opacity-0",
        )}
      />
      {cutout && (
        <canvas
          ref={cutoutRef}
          data-testid="cutout"
          className={cx(
            "absolute inset-0 size-full object-cover object-bottom",
            isSelf && mirror && "-scale-x-100",
            !cutoutReady && "hidden",
            speaking && "drop-shadow-[0_0_6px_var(--color-speaking)]",
          )}
        />
      )}
      {!active && (
        <Avatar
          name={participant.name}
          photo={participantPhoto(code, participant.photo)}
          className={compact ? "size-10 text-sm" : "aspect-square h-[min(6rem,45%)] text-2xl"}
        />
      )}
      {!participant.online && (
        <p className="absolute inset-0 grid place-items-center bg-stage/70 text-xs">{t("Menyambung ulang…")}</p>
      )}

      <div className="absolute top-2 left-2 flex items-center gap-1 text-xl leading-none">
        {participant.handRaisedAt && (
          <span className="grid size-8 place-items-center rounded-lg bg-[#f2c14b] text-ink" title={t("Mengangkat tangan")}>
            <Hand className="size-5" />
          </span>
        )}
        {participant.feedback && (
          <span title={translate(FEEDBACK[participant.feedback].label)}>{FEEDBACK[participant.feedback].icon}</span>
        )}
        {reaction && (
          <span key={reaction.id} data-testid="reaction" className={cx("animate-float-up", !compact && "text-4xl")}>
            {reaction.emoji}
          </span>
        )}
      </div>

      <div className="absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100">
        <ParticipantMenu
          participant={participant}
          trigger={(props) => (
            <button
              type="button"
              {...props}
              aria-label={t("Menu {name}", { name: participant.name })}
              className="rounded-lg bg-black/60 p-1 hover:bg-black/80"
            >
              <MoreHorizontal className="size-4" />
            </button>
          )}
        />
      </div>

      <div className="absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-xs">
        {pinned && <Pin aria-label={t("Di-pin")} className="size-3 shrink-0" />}
        {spotlighted && <Star aria-label="Spotlight" className="size-3 shrink-0" />}
        {!participant.mic && <MicOff aria-label="Mute" className="size-3 shrink-0 text-[#ff8f92]" />}
        <span className="truncate">{participant.name}</span>
      </div>

      {speaking && framed && (
        <span aria-hidden className="pointer-events-none absolute inset-0 rounded-xl ring-3 ring-speaking ring-inset" />
      )}
    </div>
  );
}
