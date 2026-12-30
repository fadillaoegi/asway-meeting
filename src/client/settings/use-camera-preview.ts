"use client";

import { createLocalVideoTrack, type LocalVideoTrack } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import { videoResolution } from "@/client/gateways/capture";
import { applyEffects, processorOn } from "@/client/gateways/video-effects";
import { errorText } from "@/client/meeting/controller";
import { usePreferences } from "@/client/preferences";

const SCREEN_CHECK_MS = 1000;

/**
 * Pratinjau kamera sendiri, lengkap dengan efek, sebelum dikirim ke siapa pun. `raw` menampilkan
 * kamera apa adanya, hanya di pratinjau ini.
 */
export function useCameraPreview(enabled: boolean, raw = false) {
  const { camId, background, filter, avatar, greenScreen } = usePreferences();
  const videoRef = useRef<HTMLVideoElement>(null);
  const refresh = useRef<(() => void) | null>(null);
  const [ready, setReady] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const [screenMissing, setScreenMissing] = useState(false);
  const showRaw = useRef(raw);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let track: LocalVideoTrack | undefined;
    let queue = Promise.resolve();

    const start = async () => {
      track = await createLocalVideoTrack({
        deviceId: camId || undefined,
        resolution: videoResolution(usePreferences.getState()),
      });
      if (!active) return track.stop();
    };
    const apply = async () => {
      if (!active || !track) return;
      setApplying(true);
      try {
        const plain = { background: { kind: "none" }, filter: null, avatar: null, greenScreen: null } as const;
        await applyEffects(track, showRaw.current ? plain : usePreferences.getState());
        if (!active) return;
        setError("");
        if (videoRef.current && !track.attachedElements.includes(videoRef.current)) track.attach(videoRef.current);
        setReady(true);
      } finally {
        if (active) setApplying(false);
      }
    };
    const enqueue = (task: () => Promise<void>) => {
      queue = queue.then(task).catch((e) => {
        if (active) setError(errorText(e));
      });
    };
    enqueue(start);
    enqueue(apply);
    // Kameranya tetap menyala saat efek diganti; hanya efeknya yang bertukar.
    refresh.current = () => enqueue(apply);
    const screenCheck = setInterval(
      () => setScreenMissing(processorOn(track)?.screenMissing ?? false),
      SCREEN_CHECK_MS,
    );

    return () => {
      active = false;
      refresh.current = null;
      clearInterval(screenCheck);
      track?.detach();
      track?.stop();
      void track?.stopProcessor().catch(() => undefined);
      setReady(false);
    };
  }, [enabled, camId]);

  const mounted = useRef(false);
  useEffect(() => {
    showRaw.current = raw;
    // Efek pertama sudah dipasang saat kameranya dinyalakan.
    if (mounted.current) refresh.current?.();
    mounted.current = true;
  }, [background, filter, avatar, greenScreen, raw]);

  return {
    videoRef,
    ready: enabled && ready,
    applying: enabled && ready && applying,
    error: enabled ? error : "",
    screenMissing: enabled && ready && screenMissing,
  };
}
