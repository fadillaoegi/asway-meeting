"use client";

import { createLocalVideoTrack, type LocalVideoTrack } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import { videoResolution } from "@/client/gateways/capture";
import { createVideoProcessor } from "@/client/gateways/video-effects";
import { errorText } from "@/client/meeting/controller";
import { usePreferences } from "@/client/preferences";

/** Pratinjau kamera sendiri, lengkap dengan efek, sebelum dikirim ke siapa pun. */
export function useCameraPreview(enabled: boolean) {
  const { camId, effect } = usePreferences();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let track: LocalVideoTrack | undefined;
    (async () => {
      try {
        track = await createLocalVideoTrack({
          deviceId: camId || undefined,
          resolution: videoResolution(usePreferences.getState()),
        });
        const processor = active ? await createVideoProcessor(effect) : undefined;
        if (processor) await track.setProcessor(processor);
        if (!active || !videoRef.current) return track.stop();
        track.attach(videoRef.current);
        setError("");
        setReady(true);
      } catch (e) {
        track?.stop();
        if (active) setError(errorText(e));
      }
    })();
    return () => {
      active = false;
      track?.detach();
      track?.stop();
      void track?.stopProcessor().catch(() => undefined);
      setReady(false);
    };
  }, [enabled, camId, effect]);

  return { videoRef, ready: enabled && ready, error: enabled ? error : "" };
}
