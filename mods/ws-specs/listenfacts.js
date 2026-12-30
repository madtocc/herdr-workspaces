// What a spec page's Listen line shows, as rules that touch nothing so node can test them. The line is herdr-ws-listen's
// answer in words and buttons, and nothing here knows who speaks the episode: where the script goes is the answer's
// "about", as it comes.

import { nowAt, sounding } from "./playfacts.js";

export const LISTEN_EVERY = 2000; // the command asked again while an episode is being made
const MADE = ["writing", "checking", "voices"]; // the three steps, in order
const STATES = ["none", "waiting", ...MADE, "stopping", "ready", "wrong", "failed"];
const STEP_WORDS = { writing: "Writing the script", checking: "A second agent checks it against the spec", voices: "Making the voices" };
export const OLD = "the spec changed after this was made";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The specs that have the line: proposed and accepted ones, whichever group they're in.
export const listenShows = (s) => Boolean(s?.id) && !["shaping", "unreadable", "declined"].includes(s.group);
export const listenArgs = (verb, id, ws) => [verb, id, "--workspace", ws, "--json"];
// An episode is on its way, or its job is ending: ask again.
export const listenBusy = (a) => a?.state === "waiting" || a?.state === "stopping" || MADE.includes(a?.state);

// exec's answer: { answer } when the command said how the episode stands, else { error } with its words.
export function listenRead(r) {
  let j = null;
  try { j = JSON.parse(String(r?.stdout ?? "")); } catch {}
  if (j?.ok === true && STATES.includes(j.state)) return { answer: j };
  const words = j?.error || String(r?.stderr ?? "").trim().split("\n").pop();
  return { error: String(words || `herdr-ws-listen gave no answer (exit ${r?.code ?? 1}).`) };
}

const pad = (n) => String(n).padStart(2, "0");
// 278 -> "4:38".
export const length = (seconds) => (Number.isFinite(seconds) && seconds >= 0 ? `${Math.floor(seconds / 60)}:${pad(Math.floor(seconds % 60))}` : "");
// "made today 14:20", "made 27 Dec"; "" without a date.
export function madeAt(at, now = Date.now()) {
  const d = new Date(at ?? NaN), n = new Date(now);
  if (isNaN(d)) return "";
  if (d.toDateString() === n.toDateString()) return `made today ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `made ${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === n.getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}

// The player's state (playfacts.js stateFrom) is about this spec's episode: one playing, or paused in the one that's
// there now (an episode made again starts anew).
export const soundIsOf = (sound, ws, id, a, now) => Boolean(sound && sound.ws === ws && sound.id === id && (sounding(sound, now) || sound.made_at === a.made_at));
// A ready episode's sound, for the line: the player's when it's this one's, else paused where it was left.
export function soundOf({ sound, ws, id, a, place = 0, rate = 1 }, now) {
  if (!soundIsOf(sound, ws, id, a, now)) return { current: false, playing: false, at: Math.min(place, a.seconds), rate };
  return { current: true, playing: sounding(sound, now), at: nowAt(sound, now), rate: sound.rate, ...(sound.error ? { error: String(sound.error) } : {}) };
}
// The line is a player once it plays or was left past its start.
export const hasPlayer = (v) => v.current || Math.floor(v.at) > 0;

export const turnsOf = (a) => (Array.isArray(a?.script) ? a.script.filter((t) => t && typeof t.text === "string") : []);

// Why one that was made didn't end as an episode: { title, under, tip, again }. again: the words of the button that
// starts it over.
function ended(a) {
  if (a.state === "wrong") {
    const wrong = (Array.isArray(a.wrong) ? a.wrong : []).filter(Boolean).map(String);
    return {
      title: "Not spoken: the script still has something wrong",
      under: wrong.length > 1 ? `${wrong[0]} · and ${wrong.length - 1} more` : wrong[0] ?? "",
      tip: wrong.join("\n"), again: "Write it again",
    };
  }
  const under = [a.todo, a.kept ? "The script is kept." : ""].filter(Boolean).join(" ");
  return { title: a.why || "The episode couldn't be made", under, tip: "", again: "Try again" };
}

// The line for an answer:
//   { listen: true, text }                          nothing made yet
//   { step: 1..3, text, of, stop: true }            being made
//   { play: true, length, made, note, script }      ready (note: something to know all the same)
//     old: true, about                              the spec changed since: said, with where a new script goes
//     remake: { title, under, tip, again }          making a new one didn't give one: the old one stays
//   { title, under, tip, script, again }            wrong or failed (title in the warning colour, under it a second line)
//   { text, stop: true }                            waiting its turn
//   { text }                                        stopping
// script: the script's Read / Hide button shows. stop: Stop shows. after: something to know after a stop, under the line.
export function listenLine(a, { now = Date.now() } = {}) {
  const script = turnsOf(a).length > 0, after = a.stopped ? { after: String(a.stopped) } : {};
  if (a.state === "none") return { listen: true, text: ["Two voices, 6 minutes at most.", a.about].filter(Boolean).join(" "), ...after };
  if (a.state === "waiting") return { text: `Waits for ${a.waitsFor || "another spec"} to be done`, stop: true };
  if (a.state === "stopping") return { text: "Stopping…" };
  const step = MADE.indexOf(a.state) + 1;
  if (step) return { step, text: STEP_WORDS[a.state], of: `· ${step} of 3`, stop: true };
  if (a.state === "ready") return {
    play: true, length: length(a.seconds), made: a.old ? OLD : madeAt(a.made_at, now), ...(a.note ? { note: String(a.note) } : {}), script,
    ...(a.old ? { old: true, about: String(a.about ?? "") } : {}), ...(a.remake ? { remake: ended(a.remake) } : {}), ...after,
  };
  return { ...ended(a), script, ...after };
}
