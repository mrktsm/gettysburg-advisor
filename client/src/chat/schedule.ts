/** Parsing for the registrar's schedule strings, e.g. "Mon / Wed · 2:35–3:25 PM; Fri · 2:10–3:00 PM". */

export const weekdays = [
  { key: 'Mon', letter: 'M' },
  { key: 'Tue', letter: 'T' },
  { key: 'Wed', letter: 'W' },
  { key: 'Thu', letter: 'Th' },
  { key: 'Fri', letter: 'F' },
] as const;

export type Meeting = {
  /** Indexes into `weekdays`. */
  days: number[];
  /** Minutes after midnight. */
  start: number;
  end: number;
  /** The time exactly as the registrar wrote it. */
  time: string;
};

function minutes(clock: string, pm: boolean) {
  const [hours, mins = '0'] = clock.split(':');
  return ((Number(hours) % 12) + (pm ? 12 : 0)) * 60 + Number(mins);
}

export function parseSchedule(schedule: string): Meeting[] {
  return schedule.split(';').flatMap((part) => {
    const [dayText = '', time = ''] = part.split('·').map((value) => value.trim());
    const match = time.match(/^(\d{1,2}(?::\d{2})?)\s*(AM|PM)?\s*[–-]\s*(\d{1,2}(?::\d{2})?)\s*(AM|PM)$/i);
    if (!match) return [];
    const [, startClock, startSuffix, endClock, endSuffix] = match;
    const end = minutes(endClock, endSuffix.toUpperCase() === 'PM');
    let start = minutes(startClock, (startSuffix ?? endSuffix).toUpperCase() === 'PM');
    // "11:30–12:20 PM" starts in the morning.
    if (!startSuffix && start > end) start -= 12 * 60;
    const days = weekdays.flatMap((day, index) => dayText.includes(day.key) ? [index] : []);
    return [{ days, start, end, time }];
  });
}

/** Registrar shorthand that says AM/PM once when every meeting shares it: "MW 2:35–3:25, F 2:10–3:00 PM". */
export function shortSchedule(meetings: Meeting[]) {
  const suffix = meetings[0]?.time.slice(-2);
  const shared = meetings.length > 1 && meetings.every(({ time }) => time.endsWith(suffix));
  return meetings.map(({ days, time }, index) => {
    const letters = days.map((day) => weekdays[day].letter).join('');
    return `${letters} ${shared && index < meetings.length - 1 ? time.slice(0, -3) : time}`;
  }).join(', ');
}
