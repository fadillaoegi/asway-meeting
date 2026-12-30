import type { LiveSession, SessionStore } from "../application/ports";

export class InMemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, LiveSession>();

  get(code: string) {
    return this.sessions.get(code);
  }
  set(code: string, live: LiveSession) {
    this.sessions.set(code, live);
  }
  delete(code: string) {
    this.sessions.delete(code);
  }
}
