"use client";

import { Download, Maximize, Pause, PenLine, Play, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ParticipantView } from "@/contracts";
import { useElementSize } from "@/client/hooks";
import { cx } from "@/client/ui";
import { type ActiveTool, AnnotationLayer, AnnotationToolbar } from "./annotation-layer";
import { useController, useMe, useMeeting, useView } from "./context";
import { downloadBlob, fileStamp } from "@/client/format";
import { t } from "@/client/i18n";
import { whiteboardImage } from "./shape-canvas";
import { useVideoTrack } from "./tile";

const BAR_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium hover:bg-white/10 [&_svg]:size-3.5";

export function ShareView({ sharers }: { sharers: ParticipantView[] }) {
  const controller = useController();
  const me = useMe();
  const { settings, roomShare } = useView();
  const viewed = useMeeting((s) => s.viewedShare);
  // Bila ada beberapa share, yang terbaru tampil lebih dulu.
  const latest = sharers.toSorted((a, b) => b.share!.startedAt - a.share!.startedAt)[0];
  const sharer = sharers.find((p) => p.id === viewed) ?? latest;
  const share = sharer.share!;
  const isMine = sharer.id === me.id;

  const whiteboard = share.kind === "whiteboard";

  const [tool, setTool] = useState<ActiveTool>(whiteboard ? "pen" : "cursor");
  const [color, setColor] = useState("#e5383b");
  const [annotating, setAnnotating] = useState(whiteboard);
  const canAnnotate =
    // Anotasi hanya beredar di ruangan tempat share itu dimulai.
    sharer.id !== roomShare?.id &&
    ((share.annotation && (isMine || me.isPrivileged || settings.allowAnnotate)) || (whiteboard && isMine));

  const area = useRef<HTMLDivElement>(null);
  const size = useElementSize(area);
  const [videoAspect, setAspect] = useState(16 / 9);
  const aspect = whiteboard ? 16 / 9 : videoAspect;
  const { ref, active } = useVideoTrack(sharer.id, "share");
  const fitted = Math.min(size.width, size.height * aspect);

  const player = isMine ? controller.media.activeShare?.player : null;

  return (
    <section aria-label={t("Share dari {name}", { name: sharer.name })} className="flex size-full min-h-0 min-w-0 flex-col gap-2">
      <div className="flex min-h-10 flex-wrap items-center justify-center gap-2">
        {sharers.length > 1 &&
          sharers.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={p.id === sharer.id}
              onClick={() => controller.store.setState({ viewedShare: p.id })}
              className={cx("h-8 rounded-lg px-3 text-xs", p.id === sharer.id ? "bg-brand" : "bg-tile")}
            >
              {p.name}
            </button>
          ))}
        <div className="flex items-center gap-1 rounded-xl bg-tile p-1 pl-3 text-xs">
          <span className="mr-1">
            {whiteboard
              ? isMine ? t("Whiteboard Anda") : t("Whiteboard {name}", { name: sharer.name })
              : isMine
                ? t("Anda sedang share")
                : t("{name} sedang share", { name: sharer.name })}
            {share.paused && ` ${t("(dijeda)")}`}
          </span>
          {canAnnotate && (
            <button
              type="button"
              aria-pressed={annotating}
              className={cx(BAR_BUTTON, annotating && "bg-white/15")}
              onClick={() => {
                setAnnotating(!annotating);
                setTool(annotating ? "cursor" : "pen");
              }}
            >
              <PenLine /> {whiteboard ? t("Gambar") : t("Anotasi")}
            </button>
          )}
          {isMine && (
            <>
              <button
                type="button"
                className={BAR_BUTTON}
                onClick={() =>
                  void controller.send({ name: "share_update", annotation: !share.annotation })
                }
              >
                {whiteboard
                  ? share.annotation
                    ? t("Hanya saya yang menggambar")
                    : t("Izinkan semua menggambar")
                  : share.annotation
                    ? t("Larang anotasi")
                    : t("Izinkan anotasi")}
              </button>
              {!whiteboard && (
                <button type="button" className={BAR_BUTTON} onClick={() => void controller.pauseShare(!share.paused)}>
                  {share.paused ? <Play /> : <Pause />} {share.paused ? t("Lanjutkan") : t("Jeda")}
                </button>
              )}
              <button
                type="button"
                className={cx(BAR_BUTTON, "bg-danger hover:bg-danger-strong")}
                onClick={() => void controller.stopShare()}
              >
                <Square /> {whiteboard ? t("Tutup whiteboard") : "Stop share"}
              </button>
            </>
          )}
          {whiteboard && (
            <button
              type="button"
              className={BAR_BUTTON}
              onClick={async () => {
                const shapes = controller.store.getState().annotations[sharer.id] ?? [];
                downloadBlob(`Whiteboard ${fileStamp(share.startedAt)}.png`, await whiteboardImage(shapes));
              }}
            >
              <Download /> {t("Simpan gambar")}
            </button>
          )}
          {!isMine && (
            <button
              type="button"
              aria-label={t("Layar penuh")}
              className={BAR_BUTTON}
              onClick={() => void area.current?.requestFullscreen()}
            >
              <Maximize />
            </button>
          )}
        </div>
      </div>

      {annotating && canAnnotate && (
        <div className="flex justify-center">
          <AnnotationToolbar sharerId={sharer.id} tool={tool} color={color} onTool={setTool} onColor={setColor} />
        </div>
      )}

      <div ref={area} className="grid min-h-0 flex-1 place-items-center overflow-hidden rounded-xl bg-black">
        <div className="relative" style={{ width: fitted, height: fitted / aspect }}>
          {whiteboard ? (
            <div data-testid="whiteboard" className="size-full bg-white" />
          ) : player ? (
            <PlayerHost player={player} onAspect={setAspect} />
          ) : (
            <video
              ref={ref}
              data-testid="share-video"
              autoPlay
              playsInline
              muted
              onResize={({ currentTarget: v }) => v.videoWidth && setAspect(v.videoWidth / v.videoHeight)}
              className="size-full"
            />
          )}
          {!active && !player && !whiteboard && (
            <p className="absolute inset-0 grid place-items-center text-sm text-fog">
              {share.paused ? t("Share sedang dijeda") : t("Menunggu gambar…")}
            </p>
          )}
          <AnnotationLayer
            key={sharer.id}
            sharerId={sharer.id}
            aspect={aspect}
            tool={canAnnotate && annotating ? tool : "cursor"}
            color={color}
          />
        </div>
      </div>
    </section>
  );
}

/** Saat berbagi file video, sharer mengendalikan pemutarnya langsung. */
function PlayerHost({ player, onAspect }: { player: HTMLVideoElement; onAspect(aspect: number): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current!;
    host.append(player);
    player.toggleAttribute("controls", true);
    player.setAttribute("class", "size-full");
    if (player.videoWidth) onAspect(player.videoWidth / player.videoHeight);
    return () => {
      // Browser menjeda video yang dilepas dari halaman; lanjutkan bila hanya pindah tata letak.
      const playing = !player.paused;
      player.remove();
      if (playing) void player.play().catch(() => undefined);
    };
  }, [player, onAspect]);
  return <div ref={ref} className="size-full" />;
}
