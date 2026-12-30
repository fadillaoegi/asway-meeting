import { Ban, Film, ImagePlus, LoaderCircle, Pipette, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type AvatarKind, AVATARS, drawAvatar, IDLE_POSE } from "@/client/avatars";
import { backgroundUrl, deleteBackground, uploadBackground } from "@/client/gateways/backgrounds-api";
import { FILTER_CSS } from "@/client/gateways/video-effects";
import { msg, t, translate } from "@/client/i18n";
import { type Background, usePreferences, type VideoFilter } from "@/client/preferences";
import { Button, cx, Toggle } from "@/client/ui";
import { CameraPreview } from "./camera-preview";

const BACKGROUNDS: { url: string; label: string; poster?: string }[] = [
  { url: "/backgrounds/studio.jpg", label: "Studio" },
  { url: "/backgrounds/library.jpg", label: msg("Ruang baca") },
  { url: "/backgrounds/dusk.jpg", label: msg("Senja") },
  { url: "/backgrounds/garden.jpg", label: msg("Kebun") },
  { url: "/backgrounds/sea.mp4", poster: "/backgrounds/sea-poster.jpg", label: msg("Laut") },
  { url: "/backgrounds/aurora.mp4", poster: "/backgrounds/aurora-poster.jpg", label: "Aurora" },
];

const DEFAULT_SCREEN = "#00b140";

const FILTERS: Record<VideoFilter, string> = {
  bright: msg("Cerah"),
  warm: msg("Hangat"),
  cool: msg("Sejuk"),
  vivid: msg("Tajam"),
  sepia: msg("Sepia"),
  mono: msg("Hitam putih"),
};

function EffectGroup({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <section role="group" aria-label={label}>
      <h3 className="text-sm font-medium">{label}</h3>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
      <div className="mt-2 grid grid-cols-3 gap-2 md:grid-cols-4">{children}</div>
    </section>
  );
}

function EffectOption({
  label,
  selected,
  onSelect,
  children,
}: {
  label: string;
  selected: boolean;
  onSelect(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cx("w-full rounded-xl border-2 p-0.5 text-xs", selected ? "border-brand" : "border-transparent")}
    >
      <span className="grid aspect-video place-items-center overflow-hidden rounded-lg bg-paper">{children}</span>
      <span className="block py-1">{translate(label)}</span>
    </button>
  );
}

function NoneOption({ selected, onSelect }: { selected: boolean; onSelect(): void }) {
  return (
    <EffectOption label={t("Tidak ada")} selected={selected} onSelect={onSelect}>
      <Ban className="size-5 text-muted" />
    </EffectOption>
  );
}

function AvatarThumbnail({ avatar }: { avatar: AvatarKind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    drawAvatar(canvas.getContext("2d")!, avatar, IDLE_POSE, canvas.width, canvas.height);
  }, [avatar]);
  return <canvas ref={ref} width={256} height={144} aria-hidden className="size-full object-cover" />;
}

function Picture({ url, filter }: { url: string; filter?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- contoh kecil, sebagian dari unggahan pengguna
  return <img src={url} alt="" className="size-full object-cover" style={{ filter }} />;
}

/** Cuplikan video diberi tanda supaya bisa dibedakan dari gambar. */
function BackdropThumbnail({ url, poster }: { url: string; poster?: string | null }) {
  if (!poster) return <Picture url={url} />;
  return (
    <span className="relative size-full">
      <Picture url={poster} />
      <span className="absolute bottom-1 left-1 grid size-5 place-items-center rounded bg-black/70 text-white">
        <Film aria-hidden className="size-3" />
      </span>
    </span>
  );
}

function Backgrounds() {
  const { background, uploadedBackgrounds: uploads, set } = usePreferences();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const choose = (next: Background) => set({ background: next });
  const isChosen = (url: string) => background.kind === "image" && background.url === url;

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const uploaded = await uploadBackground(file);
      set({
        uploadedBackgrounds: [...usePreferences.getState().uploadedBackgrounds, uploaded],
        background: { kind: "image", url: backgroundUrl(uploaded.id) },
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function remove(id: string) {
    setError("");
    try {
      await deleteBackground(id);
    } catch (e) {
      return setError((e as Error).message);
    }
    const now = usePreferences.getState();
    const inUse = now.background.kind === "image" && now.background.url === backgroundUrl(id);
    set({
      uploadedBackgrounds: now.uploadedBackgrounds.filter((other) => other.id !== id),
      // Bukan "Tidak ada", supaya ruangan asli tidak tiba-tiba terlihat di tengah rapat.
      ...(inUse && { background: { kind: "blur" } }),
    });
  }

  return (
    <>
      <EffectGroup label={t("Latar belakang")}>
        <NoneOption selected={background.kind === "none"} onSelect={() => choose({ kind: "none" })} />
        <EffectOption label="Blur" selected={background.kind === "blur"} onSelect={() => choose({ kind: "blur" })}>
          <span className="size-8 rounded-full bg-brand blur-sm" />
        </EffectOption>
        {BACKGROUNDS.map(({ url, label, poster }) => (
          <EffectOption key={url} label={label} selected={isChosen(url)} onSelect={() => choose({ kind: "image", url })}>
            <BackdropThumbnail url={url} poster={poster} />
          </EffectOption>
        ))}
        {uploads.map(({ id, poster }, index) => {
          const url = backgroundUrl(id);
          return (
            <div key={id} className="group relative">
              <EffectOption
                label={t("Unggahan {number}", { number: index + 1 })}
                selected={isChosen(url)}
                onSelect={() => choose({ kind: "image", url })}
              >
                <BackdropThumbnail url={url} poster={poster} />
              </EffectOption>
              <button
                type="button"
                aria-label={t("Hapus unggahan {number}", { number: index + 1 })}
                onClick={() => void remove(id)}
                className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-black/70 text-white group-hover:opacity-100 focus-visible:opacity-100 pointer-fine:opacity-0"
              >
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
        <label
          className={cx(
            "rounded-xl border-2 border-transparent p-0.5 text-center text-xs focus-within:border-brand",
            uploading ? "opacity-60" : "cursor-pointer",
          )}
        >
          <span className="grid aspect-video place-items-center rounded-lg border border-dashed border-line">
            {uploading ? (
              <LoaderCircle className="size-5 animate-spin text-muted" />
            ) : (
              <ImagePlus className="size-5 text-muted" />
            )}
          </span>
          <span className="block py-1">{uploading ? t("Mengunggah…") : t("Unggah latar")}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm"
            className="sr-only"
            disabled={uploading}
            onChange={(event) => {
              void upload(event.target.files?.[0]);
              // Supaya file yang sama bisa dipilih lagi.
              event.target.value = "";
            }}
          />
        </label>
      </EffectGroup>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </>
  );
}

function GreenScreen({ picking, onPicking }: { picking: boolean; onPicking(picking: boolean): void }) {
  const { greenScreen, set } = usePreferences();
  return (
    <div className="flex flex-col gap-3">
      <Toggle
        label={t("Saya punya green screen")}
        hint={t("Untuk layar polos di belakang Anda. Tepinya lebih rapi, dan barang yang Anda pegang ikut terlihat. Tidak berlaku untuk blur.")}
        checked={greenScreen !== null}
        onChange={(on) => {
          onPicking(false);
          set({ greenScreen: on ? "auto" : null });
        }}
      />
      {greenScreen !== null && (
        <div role="group" aria-label={t("Warna layar")} className="ml-7 flex flex-wrap items-center gap-2">
          <Button
            variant={greenScreen === "auto" && !picking ? "primary" : "quiet"}
            aria-pressed={greenScreen === "auto" && !picking}
            className="h-9"
            onClick={() => {
              onPicking(false);
              set({ greenScreen: "auto" });
            }}
          >
            {t("Cari otomatis")}
          </Button>
          <Button
            variant={picking ? "primary" : "quiet"}
            aria-pressed={picking}
            className="h-9"
            onClick={() => onPicking(!picking)}
          >
            <Pipette className="size-4" />
            {t("Ambil dari video")}
          </Button>
          <input
            type="color"
            aria-label={t("Warna layar")}
            value={greenScreen === "auto" ? DEFAULT_SCREEN : greenScreen}
            onChange={(event) => set({ greenScreen: event.target.value })}
            className="size-9 cursor-pointer rounded-lg border border-line bg-transparent p-1"
          />
        </div>
      )}
    </div>
  );
}

export function EffectsTab() {
  const [picking, setPicking] = useState(false);
  const { filter, avatar, mirror, set } = usePreferences();
  return (
    <div className="flex flex-col gap-4">
      <CameraPreview
        onPick={
          picking
            ? (color) => {
                setPicking(false);
                set({ greenScreen: color });
              }
            : undefined
        }
      />
      <Toggle label={t("Cerminkan video saya")} checked={mirror} onChange={(next) => set({ mirror: next })} />
      <GreenScreen picking={picking} onPicking={setPicking} />
      <Backgrounds />
      <EffectGroup label={t("Filter video")}>
        <NoneOption selected={!filter} onSelect={() => set({ filter: null })} />
        {(Object.entries(FILTERS) as [VideoFilter, string][]).map(([kind, label]) => (
          <EffectOption key={kind} label={label} selected={filter === kind} onSelect={() => set({ filter: kind })}>
            <Picture url="/backgrounds/dusk.jpg" filter={FILTER_CSS[kind]} />
          </EffectOption>
        ))}
      </EffectGroup>
      <EffectGroup
        label="Avatar"
        hint={t("Mengikuti gerak kepala, mata, dan mulut Anda. Gambar kamera asli tidak dikirim.")}
      >
        <NoneOption selected={!avatar} onSelect={() => set({ avatar: null })} />
        {(Object.entries(AVATARS) as [AvatarKind, string][]).map(([kind, label]) => (
          <EffectOption key={kind} label={label} selected={avatar === kind} onSelect={() => set({ avatar: kind })}>
            <AvatarThumbnail avatar={kind} />
          </EffectOption>
        ))}
      </EffectGroup>
    </div>
  );
}
