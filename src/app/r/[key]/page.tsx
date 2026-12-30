import type { Metadata } from "next";
import { SharedRecordingEntry } from "@/client/entry";

export const metadata: Metadata = { robots: { index: false } };

export default function Page() {
  return <SharedRecordingEntry />;
}
