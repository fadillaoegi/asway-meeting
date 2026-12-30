"use client";

import { useEffect, useRef } from "react";
import { RecorderSession } from "./recorder-session";

export default function RecorderPage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const session = new RecorderSession();
    // Ditunda sesaat, karena React di mode dev memasang komponen dua kali berturut-turut.
    const timer = setTimeout(() => {
      void session.start(canvas.current!, {
        observer: query.get("observer") ?? "",
        url: query.get("url") ?? "",
        token: query.get("token") ?? "",
      });
    });
    return () => {
      clearTimeout(timer);
      session.dispose();
    };
  }, []);
  return <canvas ref={canvas} className="fixed top-0 left-0 bg-stage" />;
}
