"use client";

import { Plus, X } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import type { PollDraft, PollQuestion, QuestionType } from "@/contracts";
import { msg, t, translate } from "@/client/i18n";
import { Button, cx, Field, Input, Modal, Select, Toggle } from "@/client/ui";

const TYPES: Record<QuestionType, string> = {
  single: msg("Pilih satu"),
  multiple: msg("Pilih beberapa"),
  short: msg("Jawaban singkat"),
};

const newQuestion = (): PollQuestion => ({
  id: crypto.randomUUID(),
  type: "single",
  text: "",
  options: ["", ""],
  correct: [],
});
export const newPoll = (): PollDraft => ({
  id: crypto.randomUUID(),
  title: "",
  anonymous: false,
  quiz: false,
  questions: [newQuestion()],
});

export function PollEditor({
  initial,
  notice,
  onClose,
  onSave,
}: {
  initial: PollDraft;
  notice?: ReactNode;
  onClose(): void;
  /** Mengembalikan true bila tersimpan. */
  onSave(poll: PollDraft): Promise<boolean>;
}) {
  const formId = useId();
  const [draft, setDraft] = useState<PollDraft>(() => ({
    id: initial.id,
    title: initial.title,
    anonymous: initial.anonymous,
    quiz: initial.quiz,
    questions: initial.questions,
  }));
  const change = (changes: Partial<PollDraft>) => setDraft((d) => ({ ...d, ...changes }));
  const changeQuestion = (id: string, changes: Partial<PollQuestion>) =>
    setDraft((d) => ({ ...d, questions: d.questions.map((q) => (q.id === id ? { ...q, ...changes } : q)) }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const questions = draft.questions.map((q) => ({
      ...q,
      options: q.type === "short" ? [] : q.options,
      correct: draft.quiz && q.type !== "short" ? q.correct : [],
    }));
    if (await onSave({ ...draft, questions })) onClose();
  }

  return (
    <Modal
      title={initial.title ? t("Ubah polling") : t("Buat polling")}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            {t("Batal")}
          </Button>
          <Button type="submit" form={formId}>
            {t("Simpan")}
          </Button>
        </>
      }
    >
      {notice}
      <form id={formId} onSubmit={submit} className="flex flex-col gap-5">
        <Field label={t("Judul")}>
          {(id) => (
            <Input id={id} autoFocus required maxLength={200} value={draft.title} onChange={(e) => change({ title: e.target.value })} />
          )}
        </Field>
        <div className="flex flex-wrap gap-6">
          <Toggle label={t("Jawaban anonim")} checked={draft.anonymous} onChange={(anonymous) => change({ anonymous })} />
          <Toggle label={t("Kuis dengan jawaban benar")} checked={draft.quiz} onChange={(quiz) => change({ quiz })} />
        </div>
        {draft.questions.map((q, index) => (
          <QuestionEditor
            key={q.id}
            number={index + 1}
            question={q}
            quiz={draft.quiz}
            onChange={(changes) => changeQuestion(q.id, changes)}
            onRemove={
              draft.questions.length > 1
                ? () => change({ questions: draft.questions.filter((other) => other.id !== q.id) })
                : undefined
            }
          />
        ))}
        <Button
          variant="ghost"
          className="self-start"
          disabled={draft.questions.length >= 50}
          onClick={() => change({ questions: [...draft.questions, newQuestion()] })}
        >
          <Plus className="size-4" /> {t("Tambah pertanyaan")}
        </Button>
      </form>
    </Modal>
  );
}

function QuestionEditor({
  number,
  question: q,
  quiz,
  onChange,
  onRemove,
}: {
  number: number;
  question: PollQuestion;
  quiz: boolean;
  onChange(changes: Partial<PollQuestion>): void;
  onRemove?: () => void;
}) {
  const setType = (type: QuestionType) =>
    onChange({
      type,
      correct: type === "single" ? q.correct.slice(0, 1) : q.correct,
      options: q.options.length < 2 ? ["", ""] : q.options,
    });
  const toggleCorrect = (index: number) =>
    onChange({
      correct:
        q.type === "single"
          ? [index]
          : q.correct.includes(index)
            ? q.correct.filter((i) => i !== index)
            : [...q.correct, index],
    });
  const removeOption = (index: number) =>
    onChange({
      options: q.options.filter((_, i) => i !== index),
      correct: q.correct.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i)),
    });
  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-line p-4">
      <legend className="px-1 text-sm font-medium">{t("Pertanyaan")} {number}</legend>
      <div className="flex gap-2">
        <Input
          aria-label={t("Teks pertanyaan {number}", { number })}
          placeholder={t("Tulis pertanyaan")}
          required
          maxLength={500}
          value={q.text}
          onChange={(e) => onChange({ text: e.target.value })}
        />
        <Select
          aria-label={t("Jenis pertanyaan {number}", { number })}
          className="max-w-44"
          value={q.type}
          onChange={(e) => setType(e.target.value as QuestionType)}
        >
          {Object.entries(TYPES).map(([value, label]) => (
            <option key={value} value={value}>
              {translate(label)}
            </option>
          ))}
        </Select>
      </div>
      {q.type !== "short" &&
        q.options.map((option, i) => (
          <div key={i} className="flex items-center gap-2">
            {quiz && (
              <input
                type={q.type === "single" ? "radio" : "checkbox"}
                name={`correct-${q.id}`}
                aria-label={t("Pilihan {number} benar", { number: i + 1 })}
                className="size-4 shrink-0 accent-brand"
                checked={q.correct.includes(i)}
                onChange={() => toggleCorrect(i)}
              />
            )}
            <Input
              aria-label={t("Pertanyaan {question} pilihan {number}", { question: number, number: i + 1 })}
              placeholder={t("Pilihan {number}", { number: i + 1 })}
              required
              maxLength={200}
              value={option}
              onChange={(e) => onChange({ options: q.options.with(i, e.target.value) })}
            />
            <button
              type="button"
              aria-label={t("Hapus pilihan {number}", { number: i + 1 })}
              disabled={q.options.length <= 2}
              onClick={() => removeOption(i)}
              className={cx("rounded-lg p-2 text-muted hover:bg-paper", q.options.length <= 2 && "invisible")}
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
      <div className="flex gap-2">
        {q.type !== "short" && q.options.length < 10 && (
          <Button variant="ghost" className="h-9" onClick={() => onChange({ options: [...q.options, ""] })}>
            {t("Tambah pilihan")}
          </Button>
        )}
        {onRemove && (
          <Button variant="ghost" className="h-9" onClick={onRemove}>
            {t("Hapus pertanyaan")}
          </Button>
        )}
      </div>
    </fieldset>
  );
}
