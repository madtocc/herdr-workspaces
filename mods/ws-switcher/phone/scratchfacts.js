// How Scratch's folders and spaces are called: one rule for the window (scratch.js) and for a phone (scratches.js). No imports, so both can load it.

export const scratchRoot = (home) => `${home}/.herdr/scratch`;

// A space's name as part of its folder's: "Bot idéa!" -> "bot-idea". "" when nothing
// of it is a letter a-z or a digit; the folder then has only its date and time.
export function scratchSlug(name) {
  let s = String(name ?? "");
  try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (_e) { /* an engine without normalize: accents drop out below */ }
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "");
}

const pad = (n) => String(n).padStart(2, "0");
const given = (name) => String(name ?? "").trim().slice(0, 80);

// name: what the person typed, "" or null for none. now: a Date. n: which one of that name in that minute, 1 to 9.
export function folderName({ name, now, n = 1 }) {
  const slug = scratchSlug(given(name));
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${slug && `-${slug}`}${n > 1 ? `-${n}` : ""}`;
}
// Unnamed, two in the same minute: "Scratch 10:20 (2)", like the folder's -2.
export const spaceName = ({ name, now, n = 1 }) => given(name) || `Scratch ${pad(now.getHours())}:${pad(now.getMinutes())}${n > 1 ? ` (${n})` : ""}`;
