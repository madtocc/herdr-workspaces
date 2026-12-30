// What the labels of a session that a phone made say of the session itself and of its space, and nowhere else what's in them.
// The switcher in Herdr's window reads them too, so nothing that only Node has is imported.
//
//   ws.phone.is         shell: a plain terminal, started without an agent
//   ws.phone.space      the name the person gave its space, as cleaned; none: it's called after its folder
//   ws.phone.space.in   the number of that start, once the window has seen to the name. Written by the window
//
// Any program on this Mac can write a label, so a name read from one is cleaned again, and it counts only beside a whole
// `ws.phone` (phonestartfacts.js).

import { startOf } from "../phonestartfacts.js";
import { asked, NAME, AT, IN } from "./namefacts.js";

export const SHELL = "ws.phone.is", SPACE = "ws.phone.space", SPACE_IN = "ws.phone.space.in";

export const isShell = (labels) => labels?.[SHELL] === "shell";

// The name a space still has to get: { space, act, name }, else null. By the same rule as a session's (namefacts.js).
export function spaceAsked(labels) {
  const act = startOf(labels)?.act, space = labels?.["herdr.space"];
  const name = act && typeof space === "string" && space ? asked({ [NAME]: labels[SPACE], [AT]: act, [IN]: labels[SPACE_IN] })?.name : "";
  return name ? { space, act, name } : null;
}

// What the window has to do about the asked names now: [{ id, name, terminal, act }], one for each terminal whose space it
// has, so that each gets the word that it's seen to. name: what the space is to be called from now on, given by the oldest
// terminal that asks, else "": it has a name, which stays. terminals: terminals(), spaces: spaces(), those of this Mac only.
// `named` says that someone gave a space its name. `name` can't: a space the window took in from labels has none of its
// own, and spaces() calls it after its folder all the same.
export function spaceNames(terminals, spaces) {
  const free = new Map(spaces.filter((s) => !s.machine).map((s) => [s.id, !s.named]));
  return terminals.filter((t) => !t.address?.includes("/") && free.has(spaceAsked(t.labels)?.space))
    .sort((a, b) => a.created_ms - b.created_ms)
    .map((t) => {
      const { space, act, name } = spaceAsked(t.labels), first = free.get(space);
      free.set(space, false);
      return { id: space, name: first ? name : "", terminal: t.address, act };
    });
}
