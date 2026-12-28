// A workspace's automations paused for a while: what its pause file says, and what that means for a
// moment. Pure: the runner (automations.js), the Automations screen and the sidebar's button read the same
// file with it (byte copies in ws-automations and ws-chrome; scripts/copies.txt).
//
// The file is ~/.herdr/workspaces/<id>/.paused.json: { "from": <ms>, "until": <ms> | null }. until null:
// until the person resumes. It stays after the pause has ended (Resume writes the moment as `until`), so a
// runner that starts later still knows which times fell in the pause and doesn't run them late. defs.js reads
// it into the workspace's def as `paused`; no automation's file is ever touched for it.

export const PAUSE_FILE = ".paused.json";
// What a run that was waiting its turn when the pause began notes in the runs (History).
export const PAUSED_NOTE = "This workspace's automations were paused.";

const time = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0;

// The file's text as a pause, null without a file. One that's there and can't be read holds until Resume
// (which writes it anew): somebody asked for a pause, so nothing starts on a guess.
export function readPause(text) {
  if (text === null || text === undefined) return null;
  try {
    const p = JSON.parse(text);
    if (time(p?.from) && (p.until === null || time(p.until))) return { from: p.from, until: p.until };
  } catch {}
  return { from: 0, until: null, broken: true };
}
export const pauseText = (p) => `${JSON.stringify({ from: p.from, until: p.until })}\n`;

// The workspace is paused at `now`. A time `t` fell in its pause, the one going on or the last one.
export const pausedNow = (p, now) => Boolean(p) && (p.until === null || now < p.until);
export const inPause = (p, t) => Boolean(p) && t >= p.from && (p.until === null || t < p.until);

// Paused from now, or going on with another end. Resumed: over now (one that had ended stays as it was).
export const pauseTo = (p, until, now) => ({ from: pausedNow(p, now) && !p.broken ? p.from : now, until });
export const resumeNow = (p, now) => (pausedNow(p, now) ? { from: p.from, until: now } : p);

// Where to look for a schedule's next time from, for when.js nextAt() (which looks after the minute it's given):
// now, or while paused such that a time on the pause's very end counts; null while the pause has no end.
export const lookFrom = (p, now) => (!pausedNow(p, now) ? now : p.until === null ? null : Math.ceil(p.until / 60e3) * 60e3 - 60e3);

// The menu's choices, each with its end on a whole minute: { id, label, until }.
export function pauseChoices(now) {
  const m = new Date(now);
  m.setHours(6, 0, 0, 0);
  const today = m.getTime() > now;
  if (!today) { m.setDate(m.getDate() + 1); m.setHours(6, 0, 0, 0); }
  return [
    { id: "hour", label: "For 1 hour", until: Math.floor((now + 3600e3) / 60e3) * 60e3 },
    { id: "morning", label: today ? "Until this morning" : "Until tomorrow morning", until: m.getTime() },
    { id: "resume", label: "Until I resume", until: null },
  ];
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n) => String(n).padStart(2, "0");
// An end in words: "15:40" today, "Mon 06:00" within six days, "4 Jan 06:00" after that.
export function endTime(ms, now) {
  const d = new Date(ms), clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (d.toDateString() === new Date(now).toDateString()) return clock;
  return Math.abs(ms - now) < 6 * 86400e3 ? `${DAYS[d.getDay()]} ${clock}` : `${d.getDate()} ${MONTHS[d.getMonth()]} ${clock}`;
}
export const pausedWords = (p, now) => (p.until === null ? "Paused until you resume" : `Paused until ${endTime(p.until, now)}`);
