// What's playing, as rules with no imports so node can test them: herdr-ws-listen (listen/play.js), the Listen line on
// a spec's page (ws-specs) and the bottom bar (ws-status) read the player's files by these. Byte copies in ws-specs
// and ws-status (scripts/copies.txt).

// Under the home folder. .player.json: the one episode that plays or is paused, { ws, id, title, seconds, at, wrote,
// playing, rate, pid, started, made_at, error? }; no file: nothing is. .speed.json: { rate }, the person's. place.json,
// in a spec's own folder: { at, made_at }, where its episode was left.
export const PLAYER_FILE = ".herdr/listen/.player.json";
export const SPEED_FILE = ".herdr/listen/.speed.json";
export const placeFile = (ws, id) => `.herdr/listen/${ws}/${String(id).replace("/", "__")}/place.json`;
export const RATES = [1, 1.25, 1.5, 2];
// The player writes where it is every half second: quiet this long, it's gone (Herdr was closed).
export const STALE_MS = 3000;

// The experiment, on the Mac only. Settings not known yet count as off.
export const listenOn = (settings, platform) => platform === "macos" && settings?.experimental?.listen === true;

export function parsed(text) { try { return JSON.parse(String(text)); } catch { return null; } }
const num = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
export const rateOf = (v) => (RATES.includes(v) ? v : 1);
export const nextRate = (r) => RATES[(RATES.indexOf(r) + 1) % RATES.length];
// The state file's content as a state, or null when it says nothing that could play.
export function stateFrom(v) {
  if (!v || typeof v.ws !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v.ws)) return null;
  if (typeof v.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v.id) || !(v.seconds > 0)) return null;
  return { ...v, title: String(v.title || v.id.split("/")[1]), at: num(v.at), wrote: num(v.wrote), rate: rateOf(v.rate), playing: v.playing === true };
}
export const placeAt = (v, made_at) => (v && v.made_at === made_at ? num(v.at) : 0);
// Where a playing state has got to by `now`.
export const movedTo = (s, now) => Math.min(s.seconds, s.at + (Math.max(0, now - s.wrote) / 1000) * s.rate);
export const sounding = (s, now) => Boolean(s?.playing) && now - s.wrote < STALE_MS;
export const nowAt = (s, now) => (sounding(s, now) ? movedTo(s, now) : s.at);
// A jump stays inside the episode, a second short of its end.
export const jumpTo = (at, seconds) => Math.min(Math.max(0, at), Math.max(0, seconds - 1));
// 72.4 -> "1:12".
export const stamp = (s) => `${Math.floor(num(s) / 60)}:${String(Math.floor(num(s) % 60)).padStart(2, "0")}`;
