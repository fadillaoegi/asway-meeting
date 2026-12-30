"use client";

import { Check, Plus } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import type { PollAnswer, PollDraft, PollQuestion, PollView, QuestionResult } from "@/contracts";
import { msg, t, translate } from "@/client/i18n";
import { newPoll, PollEditor } from "@/client/polls/poll-editor";
import { Button, Input, Modal } from "@/client/ui";
import { useController, useMe, useMeeting, useView } from "./context";

const STATUS = { draft: msg("Belum dimulai"), open: msg("Sedang berjalan"), ended: msg("Selesai") };

/** Jendela polling untuk host dan co-host. */
export function PollsDialog({ onClose }: { onClose(): void }) {
  const controller = useController();
  const { polls } = useView();
  const [editing, setEditing] = useState<PollDraft | null>(null);
  if (editing) {
    return (
      <PollEditor
        initial={editing}
        onClose={() => setEditing(null)}
        onSave={(poll) => controller.send({ name: "poll_save", poll })}
      />
    );
  }

  const running = polls.some((p) => p.status === "open");
  const act = (pollId: string, action: "delete" | "launch" | "end" | "share" | "unshare") => () =>
    void controller.send({ name: "poll_manage", pollId, action });
  return (
    <Modal
      title={t("Polling dan kuis")}
      size="lg"
      onClose={onClose}
      footer={
        <Button onClick={() => setEditing(newPoll())}>
          <Plus className="size-4" /> {t("Buat polling")}
        </Button>
      }
    >
      {polls.length === 0 && (
        <p className="text-sm text-muted">{t("Belum ada polling. Buat dulu, lalu mulai saat Anda siap bertanya.")}</p>
      )}
      <ul className="flex flex-col gap-4">
        {polls.map((poll) => (
          <li key={poll.id} data-testid="poll" className="rounded-xl border border-line p-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-40 flex-1">
                <h3 className="font-medium">{poll.title}</h3>
                <p className="text-xs text-muted">
                  {[
                    poll.quiz ? t("Kuis") : t("Polling||satuan"),
                    poll.anonymous && t("anonim"),
                    translate(STATUS[poll.status]).toLowerCase(),
                    poll.status !== "draft" && t("{count} jawaban", { count: poll.responses }),
                    poll.shared && t("hasil dibagikan"),
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              </div>
              {poll.status === "draft" && (
                <Button variant="quiet" className="h-9" onClick={() => setEditing(poll)}>
                  {t("Ubah")}
                </Button>
              )}
              {poll.status !== "open" && (
                <Button variant="quiet" className="h-9" onClick={act(poll.id, "delete")}>
                  {t("Hapus")}
                </Button>
              )}
              {poll.status === "ended" && (
                <Button variant="quiet" className="h-9" onClick={act(poll.id, poll.shared ? "unshare" : "share")}>
                  {poll.shared ? t("Berhenti membagikan") : t("Bagikan hasil")}
                </Button>
              )}
              {poll.status === "open" ? (
                <Button variant="danger" className="h-9" onClick={act(poll.id, "end")}>
                  {t("Akhiri")}
                </Button>
              ) : (
                <Button className="h-9" disabled={running} onClick={act(poll.id, "launch")}>
                  {poll.status === "draft" ? t("Mulai") : t("Ulangi")}
                </Button>
              )}
            </div>
            {poll.status !== "draft" && <Results poll={poll} />}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/** Peserta melihat polling begitu dimulai dan hasilnya begitu dibagikan. */
export function PollPrompt() {
  const controller = useController();
  const me = useMe();
  const { polls } = useView();
  const dismissed = useMeeting((s) => s.dismissedPoll);
  if (me.isPrivileged) return null;
  const poll = polls.find((p) => p.status === "open" && !p.answered) ?? polls.find((p) => p.shared);
  if (!poll) return null;
  const key = `${poll.id}:${poll.status}`;
  if (dismissed === key) return null;
  const close = () => controller.store.setState({ dismissedPoll: key });
  if (poll.status === "open") return <AnswerForm key={key} poll={poll} onClose={close} />;
  return (
    <Modal key={key} title={t("Hasil: {title}", { title: poll.title })} onClose={close}>
      <Results poll={poll} />
    </Modal>
  );
}

function AnswerForm({ poll, onClose }: { poll: PollView; onClose(): void }) {
  const controller = useController();
  const formId = useId();
  const [answers, setAnswers] = useState<Record<string, PollAnswer>>({});
  const answer = (id: string, value: PollAnswer) => setAnswers((all) => ({ ...all, [id]: value }));
  const complete = poll.questions.every((q) => {
    const value = answers[q.id];
    return typeof value === "string" ? value.trim() !== "" : (value?.length ?? 0) > 0;
  });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await controller.send({ name: "poll_submit", pollId: poll.id, answers })) {
      controller.toast(t("Jawaban terkirim"));
    }
  }
  return (
    <Modal
      title={poll.title}
      onClose={onClose}
      footer={
        <Button type="submit" form={formId} disabled={!complete}>
          {t("Kirim jawaban")}
        </Button>
      }
    >
      <p className="mb-4 text-sm text-muted">
        {poll.anonymous ? t("Jawaban Anda anonim.") : t("Host bisa melihat nama Anda pada jawaban ini.")}
      </p>
      <form id={formId} onSubmit={submit} className="flex flex-col gap-6">
        {poll.questions.map((q, index) => {
          const value = answers[q.id];
          const picked = Array.isArray(value) ? value : [];
          return (
            <fieldset key={q.id} className="flex flex-col gap-2 text-sm">
              <legend className="mb-2 font-medium">
                {index + 1}. {q.text}
              </legend>
              {q.type === "short" ? (
                <Input
                  aria-label={q.text}
                  maxLength={1000}
                  value={typeof value === "string" ? value : ""}
                  onChange={(e) => answer(q.id, e.target.value)}
                />
              ) : (
                q.options.map((option, i) => (
                  <label key={i} className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1 hover:bg-paper">
                    <input
                      type={q.type === "single" ? "radio" : "checkbox"}
                      name={q.id}
                      className="size-4 accent-brand"
                      checked={picked.includes(i)}
                      onChange={() =>
                        answer(
                          q.id,
                          q.type === "single"
                            ? [i]
                            : picked.includes(i)
                              ? picked.filter((other) => other !== i)
                              : [...picked, i],
                        )
                      }
                    />
                    {option}
                  </label>
                ))
              )}
            </fieldset>
          );
        })}
      </form>
    </Modal>
  );
}

function Results({ poll }: { poll: PollView }) {
  return (
    <div className="mt-4 flex flex-col gap-5">
      {poll.questions.map((question, index) => (
        <QuestionResults key={question.id} question={question} result={poll.results?.[index]} />
      ))}
    </div>
  );
}

function QuestionResults({ question: q, result }: { question: PollQuestion; result?: QuestionResult }) {
  if (!result) return null;
  return (
    <section className="text-sm">
      <h4 className="mb-2 font-medium">{q.text}</h4>
      {q.type === "short" ? (
        result.texts.length === 0 ? (
          <p className="text-muted">{t("Belum ada jawaban.")}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {result.texts.map((text, i) => (
              <li key={i} className="rounded-lg bg-paper px-3 py-1.5 break-words">
                {text}
              </li>
            ))}
          </ul>
        )
      ) : (
        <ul className="flex flex-col gap-2">
          {q.options.map((option, i) => {
            const count = result.counts[i];
            const percent = result.answered ? Math.round((count / result.answered) * 100) : 0;
            return (
              <li key={i}>
                <div className="flex justify-between gap-3">
                  <span className="flex items-center gap-1.5">
                    {option}
                    {q.correct.includes(i) && <Check aria-label={t("Jawaban benar")} className="size-4 text-brand" />}
                  </span>
                  <span className="shrink-0 text-muted tabular-nums">
                    {count} ({percent}%)
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper">
                  <div className="h-full rounded-full bg-brand" style={{ width: `${percent}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
