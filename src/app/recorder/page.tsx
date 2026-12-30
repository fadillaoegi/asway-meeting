import type { Metadata } from "next";
import { RecorderEntry } from "@/client/entry";

export const metadata: Metadata = {
  robots: { index: false },
  // Tanpa ini, tawaran Google Translate milik Chrome ikut terekam.
  other: { google: "notranslate" },
};

/** Dibuka oleh mesin perekam (LiveKit Egress), bukan oleh orang. */
export default function Page() {
  return <RecorderEntry />;
}
