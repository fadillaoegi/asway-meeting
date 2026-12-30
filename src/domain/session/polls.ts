import { DomainError } from "../shared/domain-error";

export type QuestionType = "single" | "multiple" | "short";

export interface PollQuestion {
  id: string;
  type: QuestionType;
  text: string;
  options: string[];
  /** Indeks jawaban benar; hanya untuk kuis. */
  correct: number[];
}

export interface PollDraft {
  id: string;
  title: string;
  anonymous: boolean;
  quiz: boolean;
  questions: PollQuestion[];
}

export type PollStatus = "draft" | "open" | "ended";

/** Pilihan disimpan sebagai indeks, jawaban singkat sebagai teks. */
export type PollAnswer = number[] | string;

export interface PollResponse {
  name: string;
  answers: Record<string, PollAnswer>;
}

export interface Poll extends PollDraft {
  status: PollStatus;
  resultsShared: boolean;
  responses: Map<string, PollResponse>;
}

export interface QuestionResult {
  questionId: string;
  answered: number;
  counts: number[];
  texts: string[];
}

const MAX_POLLS = 50;

function assertValid(draft: PollDraft) {
  for (const question of draft.questions) {
    if (question.type === "short") continue;
    if (question.options.length < 2) {
      throw new DomainError("invalid", `“${question.text}” butuh minimal 2 pilihan.`);
    }
    if (question.correct.some((index) => index >= question.options.length)) {
      throw new DomainError("invalid", "Jawaban benar tidak sesuai dengan pilihan.");
    }
    if (draft.quiz && question.correct.length === 0) {
      throw new DomainError("invalid", `Tandai jawaban benar untuk “${question.text}”.`);
    }
  }
}

export function pollResults(poll: Poll): QuestionResult[] {
  const responses = [...poll.responses.values()];
  return poll.questions.map((question) => {
    const answers = responses.map((r) => r.answers[question.id]).filter((a) => a !== undefined);
    return {
      questionId: question.id,
      answered: answers.length,
      counts: question.options.map(
        (_, index) => answers.filter((a) => Array.isArray(a) && a.includes(index)).length,
      ),
      texts: answers.filter((a) => typeof a === "string"),
    };
  });
}

/** Polling dan kuis dalam satu rapat; hanya satu yang bisa terbuka pada satu waktu. */
export class Polls {
  private readonly polls: Poll[] = [];

  all(): readonly Poll[] {
    return this.polls;
  }

  static from(drafts: readonly PollDraft[]): Polls {
    const polls = new Polls();
    for (const draft of drafts) polls.save(draft);
    return polls;
  }

  /** Pertanyaannya saja, tanpa jawaban, untuk dipakai lagi di rapat berikutnya. */
  drafts(): PollDraft[] {
    return this.polls.map(({ id, title, anonymous, quiz, questions }) => ({
      id,
      title,
      anonymous,
      quiz,
      questions,
    }));
  }

  open(): Poll | undefined {
    return this.polls.find((p) => p.status === "open");
  }

  save(draft: PollDraft) {
    assertValid(draft);
    const index = this.polls.findIndex((p) => p.id === draft.id);
    const poll: Poll = { ...draft, status: "draft", resultsShared: false, responses: new Map() };
    if (index < 0) {
      if (this.polls.length >= MAX_POLLS) throw new DomainError("invalid", `Maksimal ${MAX_POLLS} polling.`);
      this.polls.push(poll);
    } else if (this.polls[index].status !== "draft") {
      throw new DomainError("invalid", "Polling yang sudah dimulai tidak bisa diubah.");
    } else {
      this.polls[index] = poll;
    }
  }

  remove(id: string) {
    const poll = this.require(id);
    if (poll.status === "open") throw new DomainError("invalid", "Akhiri polling dulu.");
    this.polls.splice(this.polls.indexOf(poll), 1);
  }

  /** Memulai ulang polling yang sudah selesai akan mengosongkan jawabannya. */
  launch(id: string) {
    const poll = this.require(id);
    if (this.open()) throw new DomainError("invalid", "Masih ada polling lain yang berjalan.");
    for (const other of this.polls) other.resultsShared = false;
    poll.status = "open";
    poll.responses = new Map();
  }

  end(id: string) {
    const poll = this.require(id);
    if (poll.status === "open") poll.status = "ended";
  }

  share(id: string, shared: boolean) {
    const poll = this.require(id);
    if (poll.status !== "ended") throw new DomainError("invalid", "Akhiri polling sebelum membagikan hasil.");
    for (const other of this.polls) other.resultsShared = false;
    poll.resultsShared = shared;
  }

  submit(id: string, participantId: string, name: string, answers: Record<string, PollAnswer>) {
    const poll = this.require(id);
    if (poll.status !== "open") throw new DomainError("invalid", "Polling ini sudah ditutup.");
    if (poll.responses.has(participantId)) {
      throw new DomainError("invalid", "Anda sudah menjawab polling ini.");
    }
    const accepted: Record<string, PollAnswer> = {};
    for (const question of poll.questions) {
      const answer = answers[question.id];
      if (question.type === "short") {
        if (typeof answer !== "string" || !answer.trim()) throw unanswered(question);
        accepted[question.id] = answer.trim();
        continue;
      }
      const picked = Array.isArray(answer) ? [...new Set(answer)] : [];
      const valid =
        picked.length > 0 &&
        picked.every((index) => index < question.options.length) &&
        (question.type === "multiple" || picked.length === 1);
      if (!valid) throw unanswered(question);
      accepted[question.id] = picked;
    }
    poll.responses.set(participantId, { name: poll.anonymous ? "Anonim" : name, answers: accepted });
  }

  private require(id: string): Poll {
    const poll = this.polls.find((p) => p.id === id);
    if (!poll) throw new DomainError("not_found", "Polling tidak ditemukan.");
    return poll;
  }
}

const unanswered = (question: PollQuestion) =>
  new DomainError("invalid", `Jawab dulu “${question.text}”.`);
