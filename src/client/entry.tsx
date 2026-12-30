"use client";

import dynamic from "next/dynamic";

// Seluruh aplikasi bergantung pada kamera, WebSocket, dan penyimpanan browser, jadi tanpa SSR.
export const HomeEntry = dynamic(() => import("./home/home"), {
  ssr: false,
  loading: () => <Splash className="bg-paper text-muted" />,
});

export const MeetingEntry = dynamic(() => import("./meeting/meeting-app"), {
  ssr: false,
  loading: () => <Splash className="bg-stage text-fog" />,
});

export const RecorderEntry = dynamic(() => import("./recorder/recorder-page"), { ssr: false });

export const SharedRecordingEntry = dynamic(() => import("./home/shared-recording"), {
  ssr: false,
  loading: () => <Splash className="bg-paper text-muted" />,
});

function Splash({ className }: { className: string }) {
  return <div className={`grid min-h-dvh place-items-center text-sm ${className}`}>Memuat…</div>;
}
