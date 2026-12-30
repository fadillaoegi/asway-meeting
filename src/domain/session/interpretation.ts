import { DomainError } from "../shared/domain-error";

export interface Interpreter {
  participantId: string;
  /** Pasangan bahasa yang dikuasainya; ia berbicara di salah satu salurannya. */
  languages: [string, string];
}

const MAX_INTERPRETERS = 20;

/** Interpretasi bahasa: siapa penerjemahnya, dan ke saluran bahasa mana ia sedang berbicara. */
export class Interpretation {
  active = false;
  interpreters: Interpreter[] = [];
  private readonly channels = new Map<string, string>();

  assign(interpreters: Interpreter[]) {
    if (interpreters.length > MAX_INTERPRETERS) {
      throw new DomainError("invalid", `Maksimal ${MAX_INTERPRETERS} penerjemah.`);
    }
    const ids = new Set(interpreters.map((i) => i.participantId));
    if (ids.size !== interpreters.length) {
      throw new DomainError("invalid", "Satu orang hanya bisa didaftarkan sekali.");
    }
    if (interpreters.some(({ languages: [a, b] }) => a === b)) {
      throw new DomainError("invalid", "Pilih dua bahasa yang berbeda.");
    }
    this.interpreters = interpreters;
    for (const { participantId, languages } of interpreters) {
      const current = this.channels.get(participantId);
      if (!current || !languages.includes(current)) this.channels.set(participantId, languages[1]);
    }
    for (const id of [...this.channels.keys()]) if (!ids.has(id)) this.channels.delete(id);
  }

  start() {
    if (this.interpreters.length === 0) throw new DomainError("invalid", "Tunjuk penerjemah dulu.");
    this.active = true;
  }

  stop() {
    this.active = false;
  }

  switchTo(participantId: string, language: string) {
    const interpreter = this.interpreters.find((i) => i.participantId === participantId);
    if (!interpreter?.languages.includes(language)) {
      throw new DomainError("forbidden", "Anda tidak ditugaskan untuk bahasa ini.");
    }
    this.channels.set(participantId, language);
  }

  /** Saluran tempat orang ini berbicara; null berarti ia terdengar oleh semua orang. */
  channelOf(participantId: string): string | null {
    return this.active ? (this.channels.get(participantId) ?? null) : null;
  }

  languages(): string[] {
    return [...new Set(this.interpreters.flatMap((i) => i.languages))];
  }

  remove(participantId: string) {
    this.interpreters = this.interpreters.filter((i) => i.participantId !== participantId);
    this.channels.delete(participantId);
    if (this.interpreters.length === 0) this.active = false;
  }
}
