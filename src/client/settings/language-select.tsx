import type { ComponentProps } from "react";
import { t, type Language } from "@/client/i18n";
import { usePreferences } from "@/client/preferences";
import { Select } from "@/client/ui";

/** Nama bahasa ditulis dalam bahasanya sendiri, supaya tetap terbaca bila salah pilih. */
export function LanguageSelect(props: Omit<ComponentProps<typeof Select>, "value" | "onChange" | "children">) {
  const { language, set } = usePreferences();
  return (
    <Select {...props} value={language} onChange={(e) => set({ language: e.target.value as Language | "auto" })}>
      <option value="auto">{t("Otomatis")}</option>
      <option value="id" lang="id">
        Bahasa Indonesia
      </option>
      <option value="en" lang="en">
        English
      </option>
    </Select>
  );
}
