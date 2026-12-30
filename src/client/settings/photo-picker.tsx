import { useState } from "react";
import { t } from "@/client/i18n";
import { ownPhoto, squarePhoto } from "@/client/photo";
import { usePreferences } from "@/client/preferences";
import { Avatar, Button } from "@/client/ui";

export function PhotoPicker() {
  const { name, photo, set } = usePreferences();
  const [error, setError] = useState("");

  async function pick(file: File | undefined) {
    if (!file) return;
    try {
      set({ photo: await squarePhoto(file) });
      setError("");
    } catch {
      setError(t("Gambar ini tidak bisa dibuka. Pakai JPG, PNG, atau WebP."));
    }
  }

  return (
    <section aria-label={t("Foto profil")} className="flex items-center gap-4">
      <Avatar name={name || "?"} photo={ownPhoto(photo)} className="size-20 text-2xl" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-line px-3 text-sm font-medium focus-within:outline-2 focus-within:outline-brand hover:bg-paper">
            {photo ? t("Ganti foto") : t("Unggah foto")}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(event) => {
                void pick(event.target.files?.[0]);
                // Supaya file yang sama bisa dipilih lagi.
                event.target.value = "";
              }}
            />
          </label>
          {photo && (
            <Button variant="ghost" className="h-9" onClick={() => set({ photo: "" })}>
              {t("Hapus foto")}
            </Button>
          )}
        </div>
        {error ? (
          <p role="alert" className="mt-1.5 text-xs text-danger">
            {error}
          </p>
        ) : (
          <p className="mt-1.5 text-xs text-muted">
            {t("Tampil saat kamera Anda mati. Tanpa foto, yang tampil inisial nama Anda.")}
          </p>
        )}
      </div>
    </section>
  );
}
