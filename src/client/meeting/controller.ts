import type {
  AnnotationChange,
  Caption,
  MediaCredentials,
  Notice,
  ServerMessage,
  SessionCommand,
  SessionView,
} from "@/contracts";
import type { CapturedShare, ShareOptions } from "@/client/gateways/capture";
import { deviceId, ownerTokenFor, tabId } from "@/client/gateways/identity";
import { MediaRoom } from "@/client/gateways/media-room";
import { Signaling } from "@/client/gateways/signaling";
import { SpeechCaptions } from "@/client/gateways/speech";
import { CaptionTranslator } from "@/client/gateways/translator";
import { baseLanguage } from "@/client/languages";
import { downloadBlob, fileStamp } from "@/client/format";
import { t, translate } from "@/client/i18n";
import { usePreferences } from "@/client/preferences";
import { chime } from "./chime";
import { voiceVolume } from "./listening";
import { captureByOthers } from "./capture-notice";
import { MeetingRecorder } from "./recorder";
import { annotationsAfter, annotationsIn, createMeetingStore, initialMeetingState, type MeetingState } from "./store";

const REACTION_MS = 10_000;
const TOAST_MS = 5000;
const MAX_PINS = 9;
const MAX_CAPTIONS = 5000;

export function errorText(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError") {
      return t("Akses ditolak browser. Izinkan kamera/mikrofon di pengaturan situs.");
    }
    if (error.name === "NotFoundError") return t("Perangkat tidak ditemukan.");
    if (error.name === "NotReadableError") return t("Perangkat sedang dipakai aplikasi lain.");
  }
  return error instanceof Error ? error.message : t("Terjadi kesalahan.");
}

/** Menyatukan sinyal server, media, dan keadaan layar untuk satu rapat. */
export class MeetingController {
  readonly store = createMeetingStore();
  readonly media = new MediaRoom({
    onChange: () => this.syncMedia(),
    onSpeakers: (ids) => this.updateSpeakers(ids),
    onAudioBlocked: (audioBlocked) => this.store.setState({ audioBlocked }),
    onShareEnded: () => void this.stopShare(),
    onDisconnected: () => this.recoverMedia(),
    onRoomShareLost: () => this.recoverRoomShare(),
    onUndecryptable: () => this.store.setState({ undecryptable: true }),
  });

  private signaling: Signaling | null = null;
  private counter = 0;
  private reported = "";
  private heldToTalk = false;
  private recorder: MeetingRecorder | null = null;
  private credentials: MediaCredentials | null = null;
  /** Mic dan kamera yang diinginkan; dipulihkan setelah pindah ruangan atau koneksi putus. */
  private wanted: { mic: boolean; cam: boolean } | null = null;
  private readonly speech = new SpeechCaptions({
    onCaption: (caption) =>
      void this.signaling?.command({ name: "caption", ...caption }).catch(() => undefined),
    onUnavailable: (reason) => this.toast(reason, "error"),
  });
  private readonly translator = new CaptionTranslator((text, tone) => this.toast(text, tone));
  private stopWatchingPreferences: (() => void) | null = null;

  // ---------------------------------------------------------------- masuk & keluar

  async join(code: string, passcode: string, e2eeKey: string) {
    const { layout, shareLayout } = this.store.getState();
    this.store.setState({ ...initialMeetingState, layout, shareLayout, e2eeKey, phase: "connecting" }, true);
    this.reported = "";
    this.wanted = null;
    this.signaling = new Signaling({
      onMessage: (message) => this.receive(message),
      onReconnecting: (reconnecting) => this.store.setState({ reconnecting }),
      onLost: (error) => this.finish({ error }),
    });
    try {
      await this.signaling.join({
        code,
        passcode,
        name: usePreferences.getState().name,
        tabId: tabId(),
        deviceId: deviceId(),
        ownerToken: ownerTokenFor(code),
      });
    } catch (error) {
      this.signaling.close();
      this.store.setState({ phase: "prejoin" });
      throw error;
    }
    void this.signaling.command(this.photoCommand()).catch(() => undefined);
    this.stopWatchingPreferences ??= usePreferences.subscribe((next, previous) => {
      if (next.photo !== previous.photo) void this.send(this.photoCommand());
      if (this.media.connected) {
        this.media.applyPreferences(next, previous).catch((e) => this.toast(errorText(e), "error"));
      }
      this.syncCaptions();
    });
  }

  /** Server mengingatnya selama rapat, jadi tidak perlu diulang saat koneksi tersambung lagi. */
  private photoCommand(): SessionCommand {
    return { name: "set_photo", jpeg: usePreferences.getState().photo || null };
  }

  leave(newHostId?: string) {
    void this.signaling?.command({ name: "leave", newHostId }).catch(() => undefined);
    this.finish({ closeReason: "left" });
  }

  /** Halaman ditinggalkan; server memberi waktu singkat untuk kembali. */
  dispose() {
    if (this.store.getState().phase === "prejoin") return;
    this.finish({ closeReason: "left" });
  }

  private finish(result: Partial<Pick<MeetingState, "closeReason" | "error">>) {
    if (this.store.getState().phase === "closed") return;
    this.signaling?.close();
    this.stopWatchingPreferences?.();
    this.stopWatchingPreferences = null;
    this.credentials = null;
    this.speech.stop();
    // Rekaman diselesaikan sebelum media diputus, supaya tidak ada bagian yang hilang.
    void this.saveRecording();
    void this.media.disconnect();
    this.media.leaveRoomShare();
    this.store.setState({ phase: "closed", reconnecting: false, prompt: null, dialog: null, ...result });
  }

  // ---------------------------------------------------------------- perintah

  /** Kirim perintah; kegagalan ditampilkan sebagai toast. Mengembalikan true bila diterima. */
  async send(command: SessionCommand): Promise<boolean> {
    try {
      await this.signaling?.command(command);
      return true;
    } catch (error) {
      this.toast(errorText(error), "error");
      return false;
    }
  }

  toast(text: string, tone: "info" | "error" = "info") {
    const id = ++this.counter;
    this.store.setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    setTimeout(
      () => this.store.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
      TOAST_MS,
    );
  }

  // ---------------------------------------------------------------- mic & kamera

  async setMic(on: boolean) {
    if (on && !this.store.getState().view?.can.unmute) {
      this.toast(t("Host tidak mengizinkan Anda unmute."), "error");
      return;
    }
    if (this.wanted) this.wanted.mic = on;
    await this.media.setMic(on).catch((e) => this.mediaFailed(e));
    this.syncMedia();
  }

  async setCam(on: boolean) {
    const { view } = this.store.getState();
    if (on && !view?.can.startVideo) {
      const self = view?.participants.find((p) => p.id === view.selfId);
      this.toast(
        self?.videoBlocked
          ? t("Anda tidak bisa menyalakan video karena host mematikannya.")
          : t("Host tidak mengizinkan peserta menyalakan video."),
        "error",
      );
      return;
    }
    if (this.wanted) this.wanted.cam = on;
    await this.media.setCam(on).catch((e) => this.mediaFailed(e));
    this.syncMedia();
  }

  /** Gagal karena sedang berpindah ruangan bukan kesalahan; akan dicoba lagi di ruangan baru. */
  private mediaFailed(error: unknown) {
    if (this.media.connected) this.toast(errorText(error), "error");
  }

  toggleMic = () => this.setMic(!this.store.getState().mic);
  toggleCam = () => this.setCam(!this.store.getState().cam);

  /** Tahan Spasi: bicara sementara, lalu mute lagi saat dilepas. */
  pushToTalk(pressed: boolean) {
    if (pressed && !this.heldToTalk && !this.store.getState().mic) {
      this.heldToTalk = true;
      void this.setMic(true).then(() => {
        if (!this.heldToTalk) void this.setMic(false);
      });
    } else if (!pressed && this.heldToTalk) {
      this.heldToTalk = false;
      if (this.store.getState().mic) void this.setMic(false);
    }
  }

  answerPrompt(accepted: boolean) {
    const { prompt } = this.store.getState();
    this.store.setState({ prompt: null });
    if (!accepted) return;
    void (prompt === "unmute" ? this.setMic(true) : this.setCam(true));
  }

  private syncMedia() {
    const { micOn: mic, camOn: cam, avatarOn: avatar } = this.media;
    this.store.setState((s) => ({ mic, cam, mediaVersion: s.mediaVersion + 1 }));
    this.syncCaptions();
    this.syncVolumes();
    const report = `${mic}${cam}${avatar}`;
    if (!this.media.connected || report === this.reported) return;
    this.reported = report;
    void this.signaling?.command({ name: "report_media", mic, cam, avatar }).catch(() => {
      this.reported = "";
    });
  }

  private updateSpeakers(speaking: string[]) {
    this.store.setState((s) => {
      const other = speaking.find((id) => id !== s.view?.selfId);
      return { speaking, activeSpeaker: other ?? s.activeSpeaker };
    });
  }

  // ---------------------------------------------------------------- share

  /** `capture` harus dipanggil langsung dari klik, sesuai syarat browser. */
  async startShare(captured: CapturedShare, options: ShareOptions, toRooms = false) {
    await this.media.stopShare();
    if (!(await this.send({ name: "share_start", kind: captured.kind, toRooms }))) {
      captured.release();
      return;
    }
    try {
      await this.media.publishShare(captured, options);
    } catch (error) {
      this.toast(errorText(error), "error");
      await this.stopShare();
    }
  }

  async startWhiteboard() {
    await this.media.stopShare();
    await this.send({ name: "share_start", kind: "whiteboard" });
  }

  async stopShare() {
    await this.media.stopShare();
    if (this.self()?.share) await this.send({ name: "share_stop" });
  }

  async pauseShare(paused: boolean) {
    await this.media.pauseShare(paused);
    await this.send({ name: "share_update", paused });
  }

  // ---------------------------------------------------------------- rekaman

  async startRecording() {
    if (this.recorder) return;
    if (!this.store.getState().view?.can.record) {
      if (await this.send({ name: "record_request" })) this.toast(t("Permintaan merekam dikirim ke host"));
      return;
    }
    const recorder = new MeetingRecorder(this.store, this.media);
    this.recorder = recorder;
    try {
      recorder.start();
    } catch (error) {
      this.recorder = null;
      this.toast(errorText(error), "error");
      return;
    }
    window.addEventListener("beforeunload", this.warnUnsaved);
    if (!(await this.send({ name: "record_state", state: "on" }))) {
      this.recorder = null;
      window.removeEventListener("beforeunload", this.warnUnsaved);
      await recorder.stop();
    }
  }

  async pauseRecording(paused: boolean) {
    if (!this.recorder) return;
    this.recorder.pause(paused);
    await this.send({ name: "record_state", state: paused ? "paused" : "on" });
  }

  async stopRecording() {
    const saved = this.saveRecording();
    await this.send({ name: "record_state", state: null });
    await saved;
  }

  private async saveRecording() {
    const { recorder } = this;
    if (!recorder) return;
    this.recorder = null;
    const { view } = this.store.getState();
    const blob = await recorder.stop();
    window.removeEventListener("beforeunload", this.warnUnsaved);
    if (blob.size === 0) return this.toast(t("Rekaman kosong, tidak ada yang disimpan"), "error");
    const topic = (view?.topic ?? t("Rapat")).replace(/[\\/:*?"<>|]/g, "-");
    const extension = blob.type.includes("mp4") ? "mp4" : "webm";
    downloadBlob(`${topic} ${fileStamp(recorder.startedAt)}.${extension}`, blob);
    this.toast(t("Rekaman disimpan ke folder unduhan"));
  }

  private readonly warnUnsaved = (event: BeforeUnloadEvent) => event.preventDefault();

  // ---------------------------------------------------------------- live caption

  private syncCaptions() {
    const { view, mic, phase } = this.store.getState();
    const { transcribeMe, captionLanguage } = usePreferences.getState();
    if (phase === "live" && view?.settings.captions && mic && transcribeMe) {
      this.speech.start(captionLanguage);
    } else {
      this.speech.stop();
    }
  }

  private receiveCaption(participantId: string, caption: Caption) {
    this.store.setState(({ captions }) => {
      const index = captions.findLastIndex((c) => c.id === caption.id && c.participantId === participantId);
      const translated = captions[index]?.translated ?? null;
      const line = { ...caption, participantId, at: Date.now(), translated };
      return {
        captions: index < 0 ? [...captions, line].slice(-MAX_CAPTIONS) : captions.with(index, line),
      };
    });
    void this.translateCaption(participantId, caption);
  }

  /** Panggil langsung dari klik, supaya browser boleh mengunduh paket bahasanya. */
  translateCaptions(language: string) {
    usePreferences.getState().set({ captionTranslation: language });
    if (!language) return;
    const { captions } = this.store.getState();
    this.translator.prepare(["id-ID", "en-US", ...captions.map((c) => c.language)], language);
  }

  private async translateCaption(participantId: string, caption: Caption) {
    const { captionTranslation: language } = usePreferences.getState();
    if (!language || baseLanguage(language) === baseLanguage(caption.language)) return;
    const text = await this.translator.translate(caption.text, caption.language, language);
    if (!text) return;
    this.store.setState(({ captions }) => {
      const index = captions.findLastIndex((c) => c.id === caption.id && c.participantId === participantId);
      const line = captions[index];
      // Hasil dari potongan lama tidak boleh menimpa terjemahan kalimat yang sudah selesai.
      if (!line || (line.final && !caption.final)) return {};
      return { captions: captions.with(index, { ...line, translated: { language, text } }) };
    });
  }

  // ---------------------------------------------------------------- interpretasi bahasa

  listen(changes: Partial<Pick<MeetingState, "listenTo" | "muteOriginal">>) {
    this.store.setState(changes);
    this.syncVolumes();
  }

  private syncVolumes() {
    const { view, listenTo, muteOriginal } = this.store.getState();
    for (const p of view?.participants ?? []) {
      this.media.setVoiceVolume(p.id, voiceVolume(p, view!.participants, listenTo, muteOriginal));
    }
  }

  // ---------------------------------------------------------------- tampilan

  self() {
    const { view } = this.store.getState();
    return view?.participants.find((p) => p.id === view.selfId);
  }

  togglePin(id: string) {
    const max = this.self()?.canMultiPin ? MAX_PINS : 1;
    this.store.setState(({ pinned }) => ({
      pinned: pinned.includes(id) ? pinned.filter((p) => p !== id) : [...pinned, id].slice(-max),
    }));
  }

  toggleChat = () =>
    this.store.setState((s) => ({ chatOpen: !s.chatOpen, unread: s.chatOpen ? s.unread : 0 }));
  toggleParticipants = () =>
    this.store.setState((s) => ({ participantsOpen: !s.participantsOpen }));

  openChatWith(id: string) {
    this.store.setState({ chatOpen: true, unread: 0, chatTo: id });
  }

  // ---------------------------------------------------------------- pesan dari server

  private receive(message: Exclude<ServerMessage, { type: "ack" }>) {
    switch (message.type) {
      case "state":
        return this.applyView(message.view);
      case "admitted":
        this.store.setState({ chat: message.chat, annotations: message.annotations });
        this.admit(message.media);
        return;
      case "room_share":
        return void this.enterRoomShare(message.media, message.sharing);
      case "notice":
        return this.notice(message.notice);
      case "chat":
        return this.receiveChat(message.message);
      case "reaction":
        return this.showReaction(message.participantId, message.emoji);
      case "caption":
        return this.receiveCaption(message.participantId, message.caption);
      case "annotation":
        return this.applyAnnotation(message.sharerId, message.change);
      case "closed":
        return this.finish({ closeReason: message.reason });
    }
  }

  private admit(credentials: MediaCredentials) {
    this.credentials = credentials;
    // Ruangan lama ditinggalkan saat itu juga, termasuk bila masih dalam proses menyambung.
    if (this.media.roomName !== credentials.room) void this.media.disconnect();
    void this.enter(credentials);
  }

  /** Media putus sendiri. Pemindahan oleh server diabaikan karena kredensial barunya sudah datang. */
  private async enterRoomShare(media: MediaCredentials, sharing: boolean) {
    if (this.media.roomShareRole === (sharing ? "sharer" : "viewer")) return;
    const { view, e2eeKey } = this.store.getState();
    try {
      await this.media.joinRoomShare(media, sharing, view?.e2ee ? e2eeKey : null);
    } catch (error) {
      if (this.needsRoomShare()) this.toast(errorText(error), "error");
    }
  }

  private needsRoomShare() {
    return Boolean(this.store.getState().view?.roomShare || this.self()?.share?.toRooms);
  }

  private recoverRoomShare() {
    setTimeout(() => {
      if (this.credentials && this.needsRoomShare() && !this.media.roomShareRole) this.signaling?.restart();
    }, 500);
  }

  private recoverMedia() {
    const { credentials } = this;
    setTimeout(() => {
      if (credentials && this.credentials === credentials && !this.media.connected) {
        this.signaling?.restart();
      }
    }, 500);
  }

  private async enter(credentials: MediaCredentials) {
    if (this.recorder) {
      const state = this.recorder.paused ? "paused" : "on";
      if (!(await this.send({ name: "record_state", state }))) await this.saveRecording();
    }
    // Selama menunggu, bisa jadi sudah ada tujuan yang lebih baru atau rapat ditinggalkan.
    if (this.credentials !== credentials) return;
    if (this.media.roomName === credentials.room) {
      // Hanya sinyal yang sempat putus. Server menganggap mic/kamera mati, jadi laporkan ulang.
      this.reported = "";
      this.syncMedia();
      this.dropStaleShare();
      return;
    }
    this.reported = "";
    const { view: joined, e2eeKey } = this.store.getState();
    if (joined?.e2ee && !e2eeKey) {
      // Lebih baik gagal daripada diam-diam mengirim media tanpa enkripsi.
      return this.finish({ error: t("Rapat ini terenkripsi ujung ke ujung dan butuh kunci enkripsi.") });
    }
    try {
      await this.media.connect(credentials, joined?.e2ee ? e2eeKey : null);
    } catch (error) {
      if (this.credentials !== credentials) return;
      this.finish({
        error: joined?.e2ee
          ? errorText(error)
          : t("Tidak bisa tersambung ke media server. Pastikan LiveKit berjalan."),
      });
      return;
    }
    if (this.credentials !== credentials) return;
    await this.send({ name: "media_ready" });
    // Tanpa ini, proses masuk ruangan lama akan menyalakan mic di ruangan yang baru.
    if (this.credentials !== credentials) return;
    this.dropStaleShare();
    const { view } = this.store.getState();
    const { micOn, camOn } = usePreferences.getState();
    this.wanted ??= { mic: micOn && !view?.entry.muted, cam: camOn && !view?.entry.videoOff };
    const { mic, cam } = this.wanted;
    if (mic && view?.can.unmute) await this.setMic(true);
    if (this.credentials !== credentials) return;
    if (cam && view?.can.startVideo) await this.setCam(true);
    if (this.credentials !== credentials) return;
    this.syncMedia();
  }

  /** Setelah refresh, server masih mengira kita sedang share. */
  private dropStaleShare() {
    const share = this.self()?.share;
    if (share && share.kind !== "whiteboard" && !this.media.activeShare) void this.send({ name: "share_stop" });
  }

  private applyView(view: SessionView) {
    const previous = this.store.getState().view;
    const present = new Set(view.participants.map((p) => p.id));
    this.store.setState((s) => ({
      view,
      phase: view.status === "joined" ? "live" : "lobby",
      clockOffset: view.serverNow - Date.now(),
      pinned: s.pinned.filter((id) => present.has(id)),
      activeSpeaker: s.activeSpeaker && present.has(s.activeSpeaker) ? s.activeSpeaker : null,
      annotations: annotationsIn(view, s.annotations),
      breakoutInvite: this.inviteAfter(s.breakoutInvite, previous, view),
      recordingConsent: this.consentAfter(s.recordingConsent, previous, view),
      listenTo:
        view.interpretation.active && s.listenTo && view.interpretation.languages.includes(s.listenTo)
          ? s.listenTo
          : null,
      recordRequests: s.recordRequests.filter(({ participantId }) => {
        const p = view.participants.find((other) => other.id === participantId);
        return p && !p.canRecord;
      }),
    }));
    this.syncCaptions();
    this.syncVolumes();
    if (!this.needsRoomShare() && this.media.roomShareRole) this.media.leaveRoomShare();
    if (view.interpretation.active && !previous?.interpretation.active && view.status === "joined") {
      this.toast(
        view.interpretation.mine
          ? t("Anda menjadi penerjemah. Pilih bahasa yang Anda ucapkan di menu Interpretation.")
          : t("Interpretasi bahasa tersedia. Pilih bahasa di menu Interpretation."),
      );
    }
    if (view.settings.captions && !previous?.settings.captions && view.status === "joined") {
      this.toast(t("Live caption aktif. Suara Anda diproses layanan pengenal suara browser saat mic menyala."));
    }
    const sameRoom = previous?.breakout.current?.id === view.breakout.current?.id;
    if (previous?.status === "joined" && view.status === "joined" && sameRoom) {
      this.announce(previous, view);
    }
  }

  private inviteAfter(current: string | null, previous: SessionView | null, view: SessionView) {
    const { status, assigned, current: here } = view.breakout;
    if (status !== "open" || !assigned || here) return null;
    const before = previous?.breakout;
    const isNew = before?.status !== "open" || before.assigned?.id !== assigned.id;
    return isNew ? assigned.id : current;
  }

  private consentAfter(current: boolean, previous: SessionView | null, view: SessionView) {
    const now = captureByOthers(view);
    if (!now.recorded && !now.streamed) return false;
    const before = previous && captureByOthers(previous);
    return current || (now.recorded && !before?.recorded) || (now.streamed && !before?.streamed);
  }

  private announce(previous: SessionView, view: SessionView) {
    const before = new Map(previous.participants.map((p) => [p.id, p]));
    const isHost = this.self()?.role !== "participant";
    const inRooms = ["open", "closing"].includes(view.breakout.status);
    for (const p of view.participants) {
      const old = before.get(p.id);
      before.delete(p.id);
      if (p.id === view.selfId) continue;
      if (!old) {
        this.toast(inRooms ? t("{name} masuk ke ruangan ini", { name: p.name }) : t("{name} masuk ke rapat", { name: p.name }));
        chime("join");
      } else if (p.handRaisedAt && !old.handRaisedAt && isHost) {
        this.toast(t("{name} mengangkat tangan", { name: p.name }));
        chime("hand");
      }
    }
    for (const gone of before.values()) {
      const { name } = gone;
      this.toast(inRooms ? t("{name} keluar dari ruangan ini", { name }) : t("{name} keluar dari rapat", { name }));
      chime("leave");
    }
  }

  private notice(notice: Notice) {
    switch (notice.kind) {
      case "muted_by_host":
        if (this.wanted) this.wanted.mic = false;
        void this.media.setMic(false).catch(() => undefined);
        return this.toast(t("Host me-mute Anda"));
      case "video_stopped_by_host":
        if (this.wanted) this.wanted.cam = false;
        void this.media.setCam(false).catch(() => undefined);
        return this.toast(t("Host mematikan video Anda"));
      case "ask_unmute":
        return this.store.setState({ prompt: "unmute" });
      case "ask_start_video":
        return this.store.setState({ prompt: "video" });
      case "share_stopped":
        void this.media.stopShare();
        return this.toast(t("Share screen Anda dihentikan oleh {name}", { name: notice.byName }));
      case "moved_to_waiting":
        this.credentials = null;
        void this.saveRecording();
        void this.media.disconnect();
        this.store.setState({ waitingMessages: [], prompt: null });
        return;
      case "role_changed":
        return this.toast(
          {
            host: t("Anda sekarang menjadi host"),
            cohost: t("Anda sekarang menjadi co-host"),
            participant: t("Anda sekarang menjadi peserta"),
          }[notice.role],
        );
      case "waiting_joined":
        chime("knock");
        return this.toast(t("{name} ada di waiting room", { name: notice.name }));
      case "waiting_message":
        this.store.setState((s) => ({ waitingMessages: [...s.waitingMessages, notice.text] }));
        return;
      case "breakout_broadcast":
        chime("message");
        return this.toast(t("{name} ke semua room: {text}", { name: notice.fromName, text: notice.text }));
      case "breakout_help": {
        const { name, roomId, roomName } = notice;
        chime("knock");
        return this.store.setState({ breakoutHelp: { name, roomId, roomName } });
      }
      case "record_request": {
        const { participantId, name } = notice;
        chime("knock");
        return this.store.setState((s) => ({
          recordRequests: [
            ...s.recordRequests.filter((r) => r.participantId !== participantId),
            { participantId, name },
          ],
        }));
      }
      case "record_denied":
        this.toast(t("Host mencabut izin merekam"));
        void this.saveRecording();
        return;
      case "broadcast_failed": {
        const name = notice.what === "recording" ? t("Rekaman cloud||satuan") : "Live streaming";
        return this.toast(t("{name} berhenti. {detail}", { name, detail: translate(notice.detail) }), "error");
      }
    }
  }

  private receiveChat(message: MeetingState["chat"][number]) {
    const { chat, chatOpen, view } = this.store.getState();
    const index = chat.findIndex((m) => m.id === message.id);
    if (index >= 0) {
      this.store.setState({ chat: chat.with(index, message) });
      return;
    }
    const unseen = !chatOpen && message.fromId !== view?.selfId;
    if (unseen) {
      chime("message");
      this.toast(`${message.fromName}: ${message.text || message.file?.name}`.slice(0, 120));
    }
    this.store.setState((s) => ({ chat: [...chat, message], unread: s.unread + (unseen ? 1 : 0) }));
  }

  private showReaction(participantId: string, emoji: string) {
    const id = ++this.counter;
    this.store.setState((s) => ({
      reactions: [
        ...s.reactions.filter((r) => r.participantId !== participantId),
        { id, participantId, emoji },
      ],
    }));
    setTimeout(
      () => this.store.setState((s) => ({ reactions: s.reactions.filter((r) => r.id !== id) })),
      REACTION_MS,
    );
  }

  private applyAnnotation(sharerId: string, change: AnnotationChange) {
    this.store.setState(({ annotations }) => ({ annotations: annotationsAfter(annotations, sharerId, change) }));
  }
}
