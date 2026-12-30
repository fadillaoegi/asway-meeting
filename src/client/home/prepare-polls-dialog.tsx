"use client";

import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import type { OwnedMeetingView, PollDraft } from "@/contracts";
import { meetingsApi } from "@/client/gateways/meetings-api";
import { newPoll, PollEditor } from "@/client/polls/poll-editor";
import { Button, Modal } from "@/client/ui";

/** Menyusun polling sebelum rapat dimulai. */
export function PreparePollsDialog({ meeting, onClose }: { meeting: OwnedMeetingView; onClose(): void }) {
  const [polls, setPolls] = useState<PollDraft[] | null>(null);
  const [editing, setEditing] = useState<PollDraft | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    meetingsApi
      .preparation(meeting.code)
      .then((loaded) => active && setPolls(loaded.polls))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [meeting.code]);

  async function save(next: PollDraft[]) {
    setError("");
    try {
      setPolls((await meetingsApi.prepare(meeting.code, { polls: next })).polls);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }

  const alert = error && (
    <p role="alert" className="mb-4 text-sm text-danger">
      {error}
    </p>
  );

  if (editing && polls) {
    return (
      <PollEditor
        initial={editing}
        notice={alert}
        onClose={() => setEditing(null)}
        onSave={(poll) => {
          const index = polls.findIndex((p) => p.id === poll.id);
          return save(index < 0 ? [...polls, poll] : polls.with(index, poll));
        }}
      />
    );
  }
  return (
    <Modal
      title={`Polling untuk ${meeting.topic}`}
      onClose={onClose}
      footer={
        <Button disabled={!polls} onClick={() => setEditing(newPoll())}>
          <Plus className="size-4" /> Buat polling
        </Button>
      }
    >
      {alert}
      {!polls && !error && <p className="text-sm text-muted">Memuat…</p>}
      {polls?.length === 0 && (
        <p className="text-sm text-muted">Belum ada polling. Yang Anda buat di sini siap dimulai saat rapat.</p>
      )}
      <ul className="flex flex-col gap-2">
        {polls?.map((poll) => (
          <li key={poll.id} className="flex items-center gap-2 rounded-xl border border-line p-3">
            <span className="min-w-0 flex-1 text-sm">
              <span className="block truncate font-medium">{poll.title}</span>
              <span className="text-muted">{poll.questions.length} pertanyaan</span>
            </span>
            <Button variant="quiet" onClick={() => setEditing(poll)}>
              Ubah
            </Button>
            <Button variant="quiet" onClick={() => void save(polls.filter((p) => p.id !== poll.id))}>
              Hapus
            </Button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
