"use client";

import { Circle, Pause, Radio } from "lucide-react";
import { useState } from "react";
import { Button, Field, Input, MenuDivider, MenuItem, MenuLabel, Modal } from "@/client/ui";
import { captureByOthers } from "./capture-notice";
import { useController, useMe, useMeeting, useView } from "./context";

const BADGE = "flex shrink-0 items-center gap-1.5 rounded-lg bg-white/10 px-2 py-1 text-xs";

export function RecordingIndicator() {
  const { participants, recording, stream } = useView();
  const recorders = participants.filter((p) => p.recording);
  const running = recording?.status === "on" || recorders.some((p) => p.recording === "on");
  const label = running
    ? "Merekam"
    : recording?.status === "starting"
      ? "Menyiapkan rekaman…"
      : "Rekaman dijeda";
  const by = [...recorders.map((p) => p.name), ...(recording ? ["server (cloud)"] : [])];
  return (
    <>
      {by.length > 0 && (
        <span data-testid="recording" title={`Direkam oleh ${by.join(", ")}`} className={BADGE}>
          {running ? <Circle className="size-3 fill-danger text-danger" /> : <Pause className="size-3" />}
          {label}
        </span>
      )}
      {stream && (
        <span data-testid="stream" title={`Disiarkan ke ${stream.service}`} className={BADGE}>
          <Radio className={stream.status === "live" ? "size-3 text-danger" : "size-3"} />
          {stream.status === "live" ? "LIVE" : "Menyiapkan siaran…"}
          {stream.watchUrl && (
            <a href={stream.watchUrl} target="_blank" rel="noreferrer" className="underline">
              Tonton
            </a>
          )}
        </span>
      )}
    </>
  );
}

/** Tombol Record butuh menu bila ada yang bisa dipilih atau sedang berjalan. */
export function useRecordMenu() {
  const me = useMe();
  const { cloud, recording } = useView();
  return {
    active: me.recording !== null || (me.isPrivileged && recording !== null),
    hasMenu: me.recording !== null || (me.isPrivileged && cloud),
  };
}

export function RecordMenu({ close }: { close(): void }) {
  const controller = useController();
  const me = useMe();
  const { cloud, recording } = useView();
  const act = (action: () => Promise<unknown>) => () => {
    close();
    void action();
  };
  const cloudRecord = (action: "start" | "pause" | "resume" | "stop") =>
    act(() => controller.send({ name: "cloud_record", action }));
  const showCloud = me.isPrivileged && cloud;
  return (
    <>
      {showCloud && <MenuLabel>Komputer ini</MenuLabel>}
      {me.recording ? (
        <>
          <MenuItem onClick={act(() => controller.pauseRecording(me.recording !== "paused"))}>
            {me.recording === "paused" ? "Lanjutkan rekaman" : "Jeda rekaman"}
          </MenuItem>
          <MenuItem danger onClick={act(() => controller.stopRecording())}>
            Hentikan dan simpan
          </MenuItem>
        </>
      ) : (
        <MenuItem onClick={act(() => controller.startRecording())}>Rekam di komputer ini</MenuItem>
      )}
      {showCloud && (
        <>
          <MenuDivider />
          <MenuLabel>Cloud</MenuLabel>
          {recording ? (
            <>
              {recording.status !== "starting" && (
                <MenuItem onClick={cloudRecord(recording.status === "paused" ? "resume" : "pause")}>
                  {recording.status === "paused" ? "Lanjutkan rekaman cloud" : "Jeda rekaman cloud"}
                </MenuItem>
              )}
              <MenuItem danger onClick={cloudRecord("stop")}>
                Hentikan rekaman cloud
              </MenuItem>
            </>
          ) : (
            <MenuItem onClick={cloudRecord("start")}>Rekam ke cloud</MenuItem>
          )}
        </>
      )}
    </>
  );
}

/** Stream key sengaja tidak diingat, karena siapa pun yang memegangnya bisa siaran di kanal itu. */
export function StreamDialog({ onClose }: { onClose(): void }) {
  const controller = useController();
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [watchUrl, setWatchUrl] = useState("");
  const [sending, setSending] = useState(false);
  return (
    <Modal title="Siarkan langsung" size="sm" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          setSending(true);
          const started = await controller.send({
            name: "stream_start",
            url,
            key,
            watchUrl: watchUrl.trim() || null,
          });
          setSending(false);
          if (started) onClose();
        }}
      >
        <p className="text-sm text-muted">
          Salin URL dan stream key dari YouTube, Twitch, Facebook, atau layanan RTMP lain. Hanya ruang utama yang
          disiarkan, bukan breakout room.
        </p>
        <Field label="URL streaming">
          {(id) => (
            <Input
              id={id}
              required
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="rtmp://a.rtmp.youtube.com/live2"
            />
          )}
        </Field>
        <Field label="Stream key" hint="Jangan berikan ke orang lain. Kunci ini tidak disimpan.">
          {(id) => (
            <Input
              id={id}
              required
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          )}
        </Field>
        <Field label="Halaman untuk menonton (opsional)" hint="Ditampilkan ke semua peserta.">
          {(id) => (
            <Input
              id={id}
              type="url"
              value={watchUrl}
              onChange={(e) => setWatchUrl(e.target.value)}
              placeholder="https://"
            />
          )}
        </Field>
        <Button type="submit" disabled={sending}>
          {sending ? "Menyiapkan…" : "Mulai siaran"}
        </Button>
      </form>
    </Modal>
  );
}

/** Pemberitahuan rekaman untuk semua orang, dan permintaan izin merekam untuk host. */
export function RecordingPrompts() {
  const controller = useController();
  const me = useMe();
  const view = useView();
  const { consent, requests } = useMeeting((s) => ({
    consent: s.recordingConsent,
    requests: s.recordRequests,
  }));
  const accept = () => controller.store.setState({ recordingConsent: false });

  if (consent) {
    const { recorded, streamed } = captureByOthers(view);
    const title =
      recorded && streamed
        ? "Rapat ini direkam dan disiarkan langsung"
        : streamed
          ? "Rapat ini sedang disiarkan langsung"
          : "Rapat ini sedang direkam";
    return (
      <Modal
        title={title}
        size="sm"
        onClose={accept}
        footer={
          <>
            <Button variant="quiet" onClick={() => controller.leave()}>
              Keluar dari rapat
            </Button>
            <Button onClick={accept}>Mengerti</Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          Dengan tetap berada di rapat, suara, video, dan layar yang Anda bagikan ikut{" "}
          {recorded && streamed ? "terekam dan disiarkan" : streamed ? "disiarkan" : "terekam"}.
        </p>
      </Modal>
    );
  }
  const request = requests[0];
  if (!request || !me.isPrivileged) return null;
  const answer = (allowed: boolean) => {
    controller.store.setState((s) => ({ recordRequests: s.recordRequests.slice(1) }));
    if (allowed) {
      void controller.send({ name: "record_allow", participantId: request.participantId, allowed });
    }
  };
  return (
    <Modal
      key={request.participantId}
      title={`${request.name} ingin merekam rapat`}
      size="sm"
      onClose={() => answer(false)}
      footer={
        <>
          <Button variant="quiet" onClick={() => answer(false)}>
            Tolak
          </Button>
          <Button onClick={() => answer(true)}>Izinkan</Button>
        </>
      }
    >
      <p className="text-sm text-muted">Rekaman disimpan di komputer peserta itu. Semua orang akan diberi tahu.</p>
    </Modal>
  );
}
