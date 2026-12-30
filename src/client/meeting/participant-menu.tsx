"use client";

import type { ReactNode } from "react";
import type { ParticipantView, SessionCommand } from "@/contracts";
import { t } from "@/client/i18n";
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
            : item(t("Minta unmute"), { name: "ask_unmute", participantId: p.id })}
          {!targetIsHost &&
            (p.cam
              ? item(t("Matikan video"), { name: "stop_video", participantId: p.id })
              : item(t("Minta nyalakan video"), { name: "ask_start_video", participantId: p.id }))}
        </>
      )}
      {!isSelf && canDirectMessage && (
        <MenuItem onClick={run(() => controller.openChatWith(p.id))}>{t("Kirim chat langsung")}</MenuItem>
      )}
      <MenuItem onClick={run(() => controller.togglePin(p.id))}>
        {pinned ? t("Lepas pin") : t("Pin di layar saya")}
      </MenuItem>
      {me.isPrivileged && (
        <>
          {spotlighted
            ? item(t("Hapus spotlight"), { name: "spotlight", participantId: p.id, mode: "remove" })
            : item(t("Spotlight untuk semua"), { name: "spotlight", participantId: p.id, mode: "replace" })}
          {!spotlighted &&
            spotlight.length > 0 &&
            item(t("Tambah ke spotlight"), { name: "spotlight", participantId: p.id, mode: "add" })}
          {p.handRaisedAt && item(t("Turunkan tangan"), { name: "lower_hand", participantId: p.id })}
          {p.share && !isSelf && item(t("Hentikan share"), { name: "share_stop", participantId: p.id })}
        </>
      )}
      {me.isHost && !isSelf && (
        <>
          <MenuDivider />
          {item(t("Jadikan host"), { name: "make_host", participantId: p.id })}
          {item(p.role === "cohost" ? t("Cabut co-host") : t("Jadikan co-host"), {
            name: "set_cohost",
            participantId: p.id,
            cohost: p.role !== "cohost",
          })}
        </>
      )}
      {me.isPrivileged && !isSelf && p.role === "participant" && (
        item(p.canMultiPin ? t("Larang multi-pin") : t("Izinkan multi-pin"), {
          name: "allow_multi_pin",
          participantId: p.id,
          allowed: !p.canMultiPin,
        })
      )}
      {me.isPrivileged &&
        !isSelf &&
        p.role === "participant" &&
        item(p.canRecord ? t("Cabut izin merekam") : t("Izinkan merekam"), {
          name: "record_allow",
          participantId: p.id,
          allowed: !p.canRecord,
        })}
      <MenuDivider />
      {(me.isPrivileged || (isSelf && settings.allowRename)) &&
        dialog(t("Ganti nama"), { kind: "rename", participantId: p.id })}
      {isSelf && dialog(t("Ubah foto profil"), { kind: "settings", tab: "profile" })}
      {isSelf && (
        <MenuItem onClick={run(() => set({ hideSelf: !hideSelf }))}>
          {hideSelf ? t("Tampilkan video saya") : t("Sembunyikan video saya")}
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
              {item(t("Pindahkan ke waiting room"), { name: "send_to_waiting", participantId: p.id })}
              {dialog(t("Keluarkan"), { kind: "remove", participantId: p.id }, true)}
            </>
          )}
          {dialog(t("Laporkan"), { kind: "report", participantId: p.id }, true)}
        </>
      )}
    </>
  );
}
