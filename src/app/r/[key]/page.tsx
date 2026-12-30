import type { Metadata } from "next";
import { SharedRecordingEntry } from "@/client/entry";

export const metadata: Metadata = { title: "Rekaman rapat - Asway Meeting", robots: { index: false } };

export default function Page() {
  return <SharedRecordingEntry />;
}
