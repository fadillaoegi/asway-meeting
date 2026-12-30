"use client";

import { Circle, Hand, Mic, MicOff, MonitorUp, MoreHorizontal, Search, Video, VideoOff, X } from "lucide-react";
import { useState } from "react";
import type { ParticipantView } from "@/contracts";
import { t, translate } from "@/client/i18n";
import { languageLabel } from "@/client/languages";
import { participantPhoto } from "@/client/photo";
import { Avatar, MenuItem, Popover } from "@/client/ui";
import { useController, useMe, useMeeting, useView } from "./context";
import { ParticipantMenu } from "./participant-menu";
import { FEEDBACK } from "./tile";

const SMALL = "rounded-md bg-raised px-2 py-1 text-xs hover:bg-edge";

function rank(p: ParticipantView, selfId: string) {
  if (p.id === selfId) return 0;
  return { host: 1, cohost: 2, participant: 3 }[p.role];
}

export function ParticipantsPanel() {
  const controller = useController();
  const me = useMe();
  const { code, participants, waiting, settings, selfId } = useView();
  const [query, setQuery] = useState("");

  const listed = participants
    .filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
    .toSorted(
      (a, b) =>
        (a.handRaisedAt ?? Infinity) - (b.handRaisedAt ?? Infinity) ||
        rank(a, selfId) - rank(b, selfId) ||
        Number(b.mic) - Number(a.mic) ||
        a.name.localeCompare(b.name),
    );
  const openInfo = () => controller.store.setState({ dialog: { kind: "info" } });

  return (
    <section aria-label="Participants" className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between pr-2 pl-4">
        <h2 className="font-medium">Participants ({participants.length})</h2>
        <button
          type="button"
          aria-label={t("Tutup participants")}
          onClick={controller.toggleParticipants}
          className="rounded-lg p-1.5 text-fog hover:bg-white/10 hover:text-white"
        >
          <X className="size-4" />
        </button>
      </header>

      <label className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-edge bg-tile px-2.5 text-fog">
        <Search className="size-4" />
        <input
          aria-label={t("Cari peserta")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("Cari peserta")}
          className="h-8 w-full bg-transparent text-sm text-white outline-none placeholder:text-fog"
        />
      </label>

      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {waiting.length > 0 && (
          <div className="mb-3" data-testid="waiting-list">
            <div className="flex items-center justify-between gap-2 px-2 py-1.5">
              <h3 className="text-xs text-fog">Waiting room ({waiting.length})</h3>
              <span className="flex gap-1">
                <button
                  type="button"
                  className={SMALL}
                  onClick={() => controller.store.setState({ dialog: { kind: "message-waiting" } })}
                >
                  {t("Pesan")}
                </button>
                <button
                  type="button"
                  className={SMALL}
                  onClick={() => void controller.send({ name: "admit", ids: "all" })}
                >
                  Admit all
                </button>
              </span>
            </div>
            <ul>
              {waiting.map((p) => (
                <li key={p.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5">
                  <Avatar name={p.name} photo={participantPhoto(code, p.photo)} className="size-8 text-xs" />
                  <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                  <button
                    type="button"
                    className={SMALL}
                    onClick={() => void controller.send({ name: "remove", participantId: p.id })}
                  >
                    {t("Tolak")}
                  </button>
                  <button
                    type="button"
                    className="rounded-md bg-brand px-2 py-1 text-xs hover:bg-brand-strong"
                    onClick={() => void controller.send({ name: "admit", ids: [p.id] })}
                  >
                    Admit
                  </button>
                </li>
              ))}
            </ul>
            <h3 className="px-2 pt-3 pb-1 text-xs text-fog">{t("Di dalam rapat")}</h3>
          </div>
        )}
        <ul>
          {listed.map((p) => (
            <Row key={p.id} participant={p} />
          ))}
        </ul>
      </div>

      <footer className="flex shrink-0 gap-2 border-t border-edge p-3 text-sm">
        <button type="button" className="flex-1 rounded-lg bg-raised py-2 hover:bg-edge" onClick={openInfo}>
          {t("Undang")}
        </button>
        {me.isPrivileged && (
          <>
            <button
              type="button"
              className="flex-1 rounded-lg bg-raised py-2 hover:bg-edge"
              onClick={() => controller.store.setState({ dialog: { kind: "mute-all" } })}
            >
              Mute all
            </button>
            <Popover
              align="end"
              trigger={(props) => (
                <button type="button" {...props} aria-label={t("Opsi peserta")} className="rounded-lg bg-raised px-3 hover:bg-edge">
                  <MoreHorizontal className="size-4" />
                </button>
              )}
            >
              {(close) => (
                <>
                  <MenuItem onClick={() => (close(), void controller.send({ name: "ask_unmute_all" }))}>
                    {t("Minta semua unmute")}
                  </MenuItem>
                  <MenuItem onClick={() => (close(), void controller.send({ name: "lower_all_hands" }))}>
                    {t("Turunkan semua tangan")}
                  </MenuItem>
                  <MenuItem
                    checked={settings.muteOnEntry}
                    onClick={() =>
                      void controller.send({
                        name: "update_settings",
                        changes: { muteOnEntry: !settings.muteOnEntry },
                      })
                    }
                  >
                    {t("Mute peserta saat masuk")}
                  </MenuItem>
                </>
              )}
            </Popover>
          </>
        )}
      </footer>
    </section>
  );
}

function Row({ participant: p }: { participant: ParticipantView }) {
  const { code } = useView();
  const me = useMe();
  const speaking = useMeeting((s) => s.speaking.includes(p.id));
  const tags = [
    p.role === "host" && "Host",
    p.role === "cohost" && "Co-host",
    p.channel && t("Penerjemah {language}", { language: languageLabel(p.channel) }),
    p.id === me.id && t("saya"),
  ].filter(Boolean);
  return (
    <li data-testid="participant-row" className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5">
      <Avatar name={p.name} photo={participantPhoto(code, p.photo)} className="size-8 text-xs" />
      <span className="min-w-0 flex-1 truncate text-sm">
        {p.name}
        {tags.length > 0 && <span className="text-fog"> ({tags.join(", ")})</span>}
      </span>
      <ParticipantMenu
        participant={p}
        trigger={(props) => (
          <button
            type="button"
            {...props}
            aria-label={t("Menu {name}", { name: p.name })}
            className="rounded-md p-1 text-fog opacity-0 group-hover:opacity-100 hover:bg-white/10 focus-visible:opacity-100 aria-expanded:opacity-100"
          >
            <MoreHorizontal className="size-4" />
          </button>
        )}
      />
      {p.feedback && <span title={translate(FEEDBACK[p.feedback].label)}>{FEEDBACK[p.feedback].icon}</span>}
      {p.handRaisedAt && <Hand aria-label={t("Mengangkat tangan")} className="size-4 text-[#f2c14b]" />}
      {p.recording && <Circle aria-label={t("Sedang merekam")} className="size-3 fill-danger text-danger" />}
      {p.share && <MonitorUp aria-label={t("Sedang share")} className="size-4 text-[#7fd6c8]" />}
      {p.mic ? (
        <Mic aria-label={t("Mic menyala")} className={speaking ? "size-4 text-speaking" : "size-4"} />
      ) : (
        <MicOff aria-label="Mute" className="size-4 text-[#ff8f92]" />
      )}
      {p.cam ? (
        <Video aria-label={t("Video menyala")} className="size-4" />
      ) : (
        <VideoOff aria-label={t("Video mati")} className="size-4 text-[#ff8f92]" />
      )}
    </li>
  );
}
