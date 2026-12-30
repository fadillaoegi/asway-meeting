"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { type CSSProperties, useRef, useState } from "react";
import type { ImmersiveScene, ParticipantView } from "@/contracts";
import { useElementSize } from "@/client/hooks";
import { t } from "@/client/i18n";
import { usePreferences } from "@/client/preferences";
import { cx } from "@/client/ui";
import { useMeeting, useView } from "./context";
import { ASPECT, bestGrid, GAP } from "./grid";
import { ShareView } from "./share-view";
import { Tile } from "./tile";

export function Stage() {
  const view = useView();
  const { hideSelf, hideNonVideo } = usePreferences();
  const { layout, shareLayout, pinned, activeSpeaker } = useMeeting(
    ({ layout, shareLayout, pinned, activeSpeaker }) => ({ layout, shareLayout, pinned, activeSpeaker }),
  );

  const byOrder = view.participants.toSorted(
    (a, b) =>
      // Tangan terangkat paling depan sesuai urutan, lalu diri sendiri, lalu urutan masuk.
      (a.handRaisedAt ?? Infinity) - (b.handRaisedAt ?? Infinity) ||
      Number(b.id === view.selfId) - Number(a.id === view.selfId) ||
      a.joinedAt - b.joinedAt,
  );
  const filtered = byOrder.filter(
    (p) => !(hideSelf && p.id === view.selfId) && !(hideNonVideo && !p.cam),
  );
  const visible = filtered.length > 0 ? filtered : byOrder.slice(0, 1);

  const pick = (ids: string[]) =>
    ids.map((id) => view.participants.find((p) => p.id === id)).filter((p) => p !== undefined);
  // Pin (pilihan sendiri) mengalahkan spotlight (pilihan host).
  const featured = pinned.length > 0 ? pick(pinned) : pick(view.spotlight);
  const speaker =
    visible.find((p) => p.id === activeSpeaker) ??
    visible.find((p) => p.id !== view.selfId) ??
    visible[0];

  const sharers = [...view.participants, ...(view.roomShare ? [view.roomShare] : [])].filter(
    (p) => p.share && p.share.kind !== "audio",
  );
  if (sharers.length > 0) {
    const side = featured.length > 0 ? featured : [speaker];
    return (
      <div className={cx("flex size-full min-h-0 gap-2", shareLayout === "standard" ? "flex-col" : "max-md:flex-col")}>
        {shareLayout === "standard" && <Strip participants={visible} />}
        <ShareView sharers={sharers} />
        {shareLayout !== "standard" && (
          <div className={cx("shrink-0 max-md:h-40 max-md:w-full", shareLayout === "side-gallery" ? "w-1/3" : "w-64")}>
            <Gallery participants={shareLayout === "side-gallery" ? visible : side} pageSize={12} />
          </div>
        )}
      </div>
    );
  }

  if (featured.length > 0 || layout === "speaker") {
    const main = featured.length > 0 ? featured : [speaker];
    const rest = visible.filter((p) => !main.includes(p));
    return (
      <div className="flex size-full min-h-0 flex-col gap-2">
        {rest.length > 0 && <Strip participants={rest} />}
        <div className="min-h-0 flex-1">
          <Gallery participants={main} />
        </div>
      </div>
    );
  }
  if (view.settings.immersive !== "none") {
    return <Immersive scene={view.settings.immersive} participants={visible} />;
  }
  return <Gallery participants={visible} />;
}

function Strip({ participants }: { participants: ParticipantView[] }) {
  return (
    <div className="flex shrink-0 justify-center-safe gap-2 overflow-x-auto">
      {participants.map((p) => (
        <Tile key={p.id} participant={p} compact className="h-24 w-42 shrink-0" />
      ))}
    </div>
  );
}

function Gallery({ participants, pageSize }: { participants: ParticipantView[]; pageSize?: number }) {
  const gallerySize = usePreferences((s) => s.gallerySize);
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(ref);
  const [requested, setPage] = useState(0);

  const perPage = pageSize ?? gallerySize;
  const pages = Math.max(1, Math.ceil(participants.length / perPage));
  const page = Math.min(requested, pages - 1);
  const shown = participants.slice(page * perPage, (page + 1) * perPage);
  const { columns, tileWidth } = bestGrid(shown.length, width, height);

  return (
    <div ref={ref} className="relative size-full min-h-0 min-w-0">
      <div className="absolute inset-0 grid place-content-center">
        <div className="flex flex-wrap justify-center gap-2" style={{ width: columns * (tileWidth + GAP) }}>
          {tileWidth > 0 &&
            shown.map((p) => (
              <Tile
                key={p.id}
                participant={p}
                compact={tileWidth < 260}
                style={{ width: tileWidth, height: tileWidth / ASPECT }}
              />
            ))}
        </div>
      </div>
      {pages > 1 && (
        <>
          <PageButton side="left" disabled={page === 0} label={`${page + 1}/${pages}`} onClick={() => setPage(page - 1)} />
          <PageButton
            side="right"
            disabled={page === pages - 1}
            label={`${page + 1}/${pages}`}
            onClick={() => setPage(page + 1)}
          />
        </>
      )}
    </div>
  );
}

function PageButton({
  side,
  label,
  disabled,
  onClick,
}: {
  side: "left" | "right";
  label: string;
  disabled: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      aria-label={side === "left" ? t("Halaman sebelumnya") : t("Halaman berikutnya")}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "absolute top-1/2 grid -translate-y-1/2 place-items-center rounded-lg bg-black/60 px-1.5 py-3 text-xs hover:bg-black/80 disabled:opacity-30",
        side === "left" ? "left-1" : "right-1",
      )}
    >
      {side === "left" ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
      {label}
    </button>
  );
}

interface Scene {
  background: string;
  /** Bingkai untuk yang latarnya tidak bisa dipotong: avatar, atau tanpa video. */
  frame: string;
  /** Perabot di depan setiap orang, tepat di bawah gambarnya. */
  seat: CSSProperties;
}

const SCENES: Record<Exclude<ImmersiveScene, "none">, Scene> = {
  auditorium: {
    background:
      "radial-gradient(ellipse at 50% -10%, #f3d9a4 0%, #7a3b2e 35%, #2a1210 75%), repeating-linear-gradient(#0000 0 60px, #0003 60px 64px)",
    frame: "rounded-t-[45%] rounded-b-lg",
    seat: { background: "linear-gradient(#b5343c, #6d1a22)", borderRadius: "14px 14px 4px 4px" },
  },
  classroom: {
    background: "linear-gradient(#dfe9e4 0 38%, #b98d5f 38% 41%, #d9b98f 41%)",
    frame: "rounded-2xl border-4 border-[#8a6239]",
    seat: {
      background: "linear-gradient(#c08a55 0 30%, #8a5f38 30%)",
      borderRadius: "4px",
      boxShadow: "0 6px 10px #0003",
    },
  },
  cafe: {
    background:
      "radial-gradient(circle at 20% 10%, #ffd9918c, #0000 25%), radial-gradient(circle at 75% 15%, #ffd9918c, #0000 25%), linear-gradient(#33433c, #1c2521)",
    frame: "rounded-full",
    seat: { background: "linear-gradient(#6b4a35 0 35%, #3f2a1e 35%)", borderRadius: "50% / 40%" },
  },
};

const SEAT_HEIGHT = 0.12;

/** Semua peserta duduk di satu ruangan yang sama; dipilih host untuk semua orang. */
function Immersive({
  scene,
  participants,
}: {
  scene: Exclude<ImmersiveScene, "none">;
  participants: ParticipantView[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(ref);
  const seated = participants.slice(0, 25);
  const { columns, tileWidth } = bestGrid(seated.length, width * 0.9, height * 0.78);
  const { background, frame, seat } = SCENES[scene];
  const size = Math.min(tileWidth, 420);
  return (
    <div
      ref={ref}
      data-testid="immersive"
      style={{ background }}
      className="grid size-full content-end justify-center overflow-hidden rounded-2xl pb-[4%]"
    >
      <div className="flex flex-wrap justify-center gap-y-3" style={{ width: columns * (size + 1) }}>
        {seated.map((p) => (
          <div key={p.id} className="flex flex-col items-center" style={{ width: size }}>
            <Tile
              participant={p}
              compact={size < 260}
              cutout
              className={frame}
              style={{ width: size * 0.92, height: (size * 0.92) / ASPECT }}
            />
            <div aria-hidden style={{ ...seat, width: size * 0.96, height: size * SEAT_HEIGHT }} />
          </div>
        ))}
      </div>
    </div>
  );
}
