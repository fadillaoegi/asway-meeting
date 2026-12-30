export type Recurrence = "none" | "daily" | "weekly" | "monthly";

export interface Schedule {
  startsAt: number;
  durationMinutes: number;
  timeZone: string;
  recurrence: Recurrence;
}

const DAY = 24 * 60 * 60 * 1000;

function addMonths(epoch: number, months: number): number {
  const date = new Date(epoch);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.getTime();
}

/** Waktu mulai kejadian yang sedang berlangsung atau berikutnya; null bila jadwal sudah lewat. */
export function nextOccurrence(schedule: Schedule, now: number): number | null {
  const { startsAt, recurrence } = schedule;
  const length = schedule.durationMinutes * 60_000;
  if (startsAt + length > now) return startsAt;

  switch (recurrence) {
    case "none":
      return null;
    case "daily":
    case "weekly": {
      const step = recurrence === "daily" ? DAY : 7 * DAY;
      const passed = Math.floor((now - length - startsAt) / step) + 1;
      return startsAt + passed * step;
    }
    case "monthly": {
      let index = 1;
      while (addMonths(startsAt, index) + length <= now) index++;
      return addMonths(startsAt, index);
    }
  }
}
