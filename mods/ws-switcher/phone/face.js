// Each phone's switch "Ask for Face ID" (on Android, for a fingerprint), kept with that phone in phones.json: `face: false`
// while it's off, and no such key while it's on, as when a phone is added. Whatever can't be read counts as on, so ask for
// `=== false` and never for "not true": null is an answer here.

import { onList } from "./book.js";

const valueOf = (p) => (p.face === undefined || p.face === true ? true : p.face === false ? false : null);

// false: this phone's changes need no signature. true: they do. null: it can't be told (the list can't be read, the phone
// isn't on it, or something else stands there), which counts as true.
export function faceOf(book, id) {
  try {
    const p = book.phones().find((x) => x.id === id);
    return p && onList(p) ? valueOf(p) : null;
  } catch { return null; }
}

// was: what the phone showed (null counts as on). to: true or false. Compared under the list's lock, on what the file says
// then: { is: "in", now }, or { is: "no", why, now? } with why "changed", "phone" (it was removed meanwhile) or "write".
// Whether turning it off was signed is the caller's to check.
export function setFace(book, id, was, to) {
  if (typeof to !== "boolean" || (was !== null && typeof was !== "boolean")) throw new TypeError("not a switch");
  let said = { is: "no", why: "phone" };
  try {
    book.edit(id, (p) => {
      if (!onList(p)) return false;
      const now = valueOf(p);
      if ((now === false) !== (was === false)) { said = { is: "no", why: "changed", now }; return false; }
      said = { is: "in", now: to };
      if (now === to) return false;
      if (to) delete p.face; else p.face = false;
    });
  } catch {
    // It may have failed only after the new list was in its place.
    if (said.is === "in" && faceOf(book, id) !== to) said = { is: "no", why: "write" };
    else if (said.why === "phone") said = { is: "no", why: "write" };
  }
  return said;
}
