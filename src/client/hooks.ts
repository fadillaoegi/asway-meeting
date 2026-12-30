"use client";

import { type RefObject, useEffect, useState } from "react";

export function useElementSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Label perangkat baru terisi setelah izin diberikan, jadi `refreshKey` memicu baca ulang. */
export function useDevices(refreshKey?: unknown) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const list = await navigator.mediaDevices.enumerateDevices();
      if (active) setDevices(list.filter((device) => device.deviceId));
    };
    void load();
    navigator.mediaDevices.addEventListener("devicechange", load);
    return () => {
      active = false;
      navigator.mediaDevices.removeEventListener("devicechange", load);
    };
  }, [refreshKey]);
  return {
    mics: devices.filter((d) => d.kind === "audioinput"),
    cams: devices.filter((d) => d.kind === "videoinput"),
    speakers: devices.filter((d) => d.kind === "audiooutput"),
  };
}

/** Tingkat suara mikrofon 0..1. */
export function useMicLevel(enabled: boolean, deviceId: string) {
  const [level, setLevel] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let active = true;
    navigator.mediaDevices
      .getUserMedia({ audio: { deviceId: deviceId || undefined } })
      .then((granted) => {
        stream = granted;
        if (!active) return stream.getTracks().forEach((track) => track.stop());
        setFailed(false);
        context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaStreamSource(stream).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        timer = setInterval(() => {
          analyser.getFloatTimeDomainData(samples);
          const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
          setLevel(Math.min(1, rms * 6));
        }, 100);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      void context?.close();
      setLevel(0);
    };
  }, [enabled, deviceId]);
  return { level, failed };
}
