import { randomInt, randomUUID } from "node:crypto";
import type { Clock, IdGenerator, Logger, Scheduler } from "../application/ports";

// Tanpa karakter yang mudah tertukar (0/O, 1/l/I).
const PASSCODE_ALPHABET = "23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";

export const systemIds: IdGenerator = {
  uuid: randomUUID,
  random: Math.random,
  digits: (length) =>
    String(randomInt(1, 10)) +
    Array.from({ length: length - 1 }, () => randomInt(0, 10)).join(""),
  passcode: () =>
    Array.from({ length: 6 }, () => PASSCODE_ALPHABET[randomInt(PASSCODE_ALPHABET.length)]).join(""),
};

export const systemClock: Clock = { now: Date.now };

export const systemScheduler: Scheduler = {
  after: (ms, task) => void setTimeout(task, ms),
};

export const consoleLogger: Logger = {
  error: (message, error) => console.error(`[asway] ${message}:`, error),
};
