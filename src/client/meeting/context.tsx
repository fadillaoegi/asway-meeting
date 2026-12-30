"use client";

import { createContext, type ReactNode, useContext } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { ParticipantView, SessionView } from "@/contracts";
import type { MeetingController } from "./controller";
import type { MeetingState } from "./store";

const MeetingContext = createContext<MeetingController | null>(null);

export function MeetingProvider({
  controller,
  children,
}: {
  controller: MeetingController;
  children: ReactNode;
}) {
  return <MeetingContext value={controller}>{children}</MeetingContext>;
}

export function useController(): MeetingController {
  const controller = useContext(MeetingContext);
  if (!controller) throw new Error("useController dipakai di luar MeetingProvider.");
  return controller;
}

export function useMeeting<T>(selector: (state: MeetingState) => T): T {
  return useStore(useController().store, useShallow(selector));
}

/** Hanya dipakai oleh komponen yang tampil setelah server mengirim keadaan rapat. */
export function useView(): SessionView {
  return useMeeting((s) => s.view!);
}

export interface Me extends ParticipantView {
  isHost: boolean;
  /** Host atau co-host. */
  isPrivileged: boolean;
}

export function useMe(): Me {
  const view = useView();
  const self = view.participants.find((p) => p.id === view.selfId)!;
  return { ...self, isHost: self.role === "host", isPrivileged: self.role !== "participant" };
}
