import type { Caption } from "@/contracts";
import { msg, t, translate } from "@/client/i18n";

// Web Speech API belum ada di definisi tipe DOM bawaan TypeScript.
interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  abort(): void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionConstructor = new () => Recognition;

const constructorOf = () => {
  const w = window as unknown as Partial<
    Record<"SpeechRecognition" | "webkitSpeechRecognition", RecognitionConstructor>
  >;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

export const supportsSpeech = () => constructorOf() !== undefined;

const INTERIM_MS = 400;
const RESTART_MS = 300;

const FATAL: Record<string, string> = {
  "not-allowed": msg("Browser menolak pengenalan suara, jadi ucapan Anda tidak masuk caption."),
  "service-not-allowed": msg("Pengenalan suara tidak diizinkan di browser ini."),
  "language-not-supported": msg("Bahasa caption ini tidak didukung browser Anda."),
  network: msg("Layanan pengenalan suara tidak bisa dihubungi. Ucapan Anda tidak masuk caption."),
};

/** Mengubah ucapan sendiri menjadi teks; setiap peserta hanya mentranskrip mikrofonnya. */
export class SpeechCaptions {
  private active: Recognition | null = null;
  private language = "";
  private failed = false;

  constructor(
    private readonly handlers: {
      onCaption(caption: Omit<Caption, "name">): void;
      onUnavailable(reason: string): void;
    },
  ) {}

  start(language: string) {
    if (this.active && this.language === language) return;
    if (this.language !== language) this.failed = false;
    this.stop();
    if (this.failed) return;
    this.language = language;
    const Constructor = constructorOf();
    if (!Constructor) {
      return this.fail(t("Browser ini belum mendukung transkrip. Caption orang lain tetap tampil."));
    }
    this.listen(new Constructor());
  }

  stop() {
    const recognition = this.active;
    this.active = null;
    recognition?.abort();
  }

  private fail(reason: string) {
    this.failed = true;
    this.stop();
    this.handlers.onUnavailable(translate(reason));
  }

  private listen(recognition: Recognition) {
    this.active = recognition;
    recognition.lang = this.language;
    recognition.continuous = true;
    recognition.interimResults = true;

    let ids: string[] = [];
    let lastSent = 0;
    recognition.onresult = ({ resultIndex, results }) => {
      if (this.active !== recognition) return;
      for (let i = resultIndex; i < results.length; i++) {
        const text = results[i][0].transcript.trim().slice(0, 1000);
        const final = results[i].isFinal;
        if (!text || (!final && Date.now() - lastSent < INTERIM_MS)) continue;
        lastSent = Date.now();
        ids[i] ??= crypto.randomUUID();
        this.handlers.onCaption({ id: ids[i], text, language: this.language, final });
      }
    };
    recognition.onerror = ({ error }) => {
      if (this.active === recognition && FATAL[error]) this.fail(FATAL[error]);
    };
    // Browser berhenti sendiri setelah hening; mulai lagi selama masih dibutuhkan.
    recognition.onend = () => {
      ids = [];
      setTimeout(() => {
        if (this.active === recognition) recognition.start();
      }, RESTART_MS);
    };
    recognition.start();
  }
}
