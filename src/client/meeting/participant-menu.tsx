"use client";

import type { ReactNode } from "react";
import type { ParticipantView, SessionCommand } from "@/contracts";
import { usePreferences } from "@/client/preferences";
import { MenuDivider, MenuItem, Popover } from "@/client/ui";
import { useController, useMe, useMeeting, useView } from "./context";
import type { RoomDialog } from "./store";

/** Menu tindakan untuk satu peserta; dipakai di kotak video dan daftar peserta. */
export function ParticipantMenu({
  participant: p,
  trigger,
}: {
  participant: ParticipantView;
  trigger: Parameters<typeof Popover>[0]["trigger"];
}) {
  return (
    <Popover align="end" trigger={trigger}>
      {(close) => <Items p={p} close={close} />}
    </Popover>
  );
}

function Items({ p, close }: { p: ParticipantView; close(): void }) {
  const controller = useController();
  const me = useMe();
  const { settings, spotlight, hostName } = useView();
  const pinned = useMeeting((s) => s.pinned.includes(p.id));
  const { hideSelf, set } = usePreferences();

  const isSelf = p.id === me.id;
  const spotlighted = spotlight.includes(p.id);
  const targetIsHost = p.role === "host";
  const canDirectMessage =
    me.isPrivileged || settings.chat === "direct" || (settings.chat !== "none" && p.role !== "participant");

  const run = (action: () => void) => () => {
    close();
    action();
  };
  const item = (label: ReactNode, command: SessionCommand) => (
    <MenuItem onClick={run(() => void controller.send(command))}>{label}</MenuItem>
  );
  const dialog = (label: string, value: RoomDialog, danger = false) => (
    <MenuItem danger={danger} onClick={run(() => controller.store.setState({ dialog: value }))}>
      {label}
    </MenuItem>
  );

  return (
    <>
      {me.isPrivileged && !isSelf && (
        <>
          {p.mic
            ? item("Mute", { name: "mute", participantId: p.id })
            : item("Minta unmute", { name: "ask_unmute", participantId: p.id })}
          {!targetIsHost &&
            (p.cam
              ? item("Matikan video", { name: "stop_video", participantId: p.id })
              : item("Minta nyalakan video", { name: "ask_start_video", participantId: p.id }))}
        </>
      )}
      {!isSelf && canDirectMessage && (
        <MenuItem onClick={run(() => controller.openChatWith(p.id))}>Kirim chat langsung</MenuItem>
      )}
      <MenuItem onClick={run(() => controller.togglePin(p.id))}>
        {pinned ? "Lepas pin" : "Pin di layar saya"}
      </MenuItem>
      {me.isPrivileged && (
        <>
          {spotlighted
            ? item("Hapus spotlight", { name: "spotlight", participantId: p.id, mode: "remove" })
            : item("Spotlight untuk semua", { name: "spotlight", participantId: p.id, mode: "replace" })}
          {!spotlighted &&
            spotlight.length > 0 &&
            item("Tambah ke spotlight", { name: "spotlight", participantId: p.id, mode: "add" })}
          {p.handRaisedAt && item("Turunkan tangan", { name: "lower_hand", participantId: p.id })}
          {p.share && !isSelf && item("Hentikan share", { name: "share_stop", participantId: p.id })}
        </>
      )}
      {me.isHost && !isSelf && (
        <>
          <MenuDivider />
          {item("Jadikan host", { name: "make_host", participantId: p.id })}
          {item(p.role === "cohost" ? "Cabut co-host" : "Jadikan co-host", {
            name: "set_cohost",
            participantId: p.id,
            cohost: p.role !== "cohost",
          })}
        </>
      )}
      {me.isPrivileged && !isSelf && p.role === "participant" && (
        item(p.canMultiPin ? "Larang multi-pin" : "Izinkan multi-pin", {
          name: "allow_multi_pin",
          participantId: p.id,
          allowed: !p.canMultiPin,
        })
      )}
      {me.isPrivileged &&
        !isSelf &&
        p.role === "participant" &&
        item(p.canRecord ? "Cabut izin merekam" : "Izinkan merekam", {
          name: "record_allow",
          participantId: p.id,
          allowed: !p.canRecord,
        })}
      <MenuDivider />
      {(me.isPrivileged || (isSelf && settings.allowRename)) &&
        dialog("Ganti nama", { kind: "rename", participantId: p.id })}
      {isSelf && (
        <MenuItem onClick={run(() => set({ hideSelf: !hideSelf }))}>
          {hideSelf ? "Tampilkan video saya" : "Sembunyikan video saya"}
        </MenuItem>
      )}
      {isSelf && me.isOwner && !me.isHost && item("Reclaim host", { name: "reclaim_host" })}
      {isSelf &&
        !hostName &&
        dialog("Claim host", { kind: "claim-host" })}
      {!isSelf && (
        <>
          {me.isPrivileged && !targetIsHost && (
            <>
              {item("Pindahkan ke waiting room", { name: "send_to_waiting", participantId: p.id })}
              {dialog("Keluarkan", { kind: "remove", participantId: p.id }, true)}
            </>
          )}
          {dialog("Laporkan", { kind: "report", participantId: p.id }, true)}
        </>
      )}
    </>
  );
}
