// The labels of a session that was started from a phone, and nowhere else what's in them. No imports, so the mod in Herdr's
// window, the worker and a test can all read them.
//
//   ws.phone         <workspace>/<phone>/<act>: whose it is, which phone started it, and the number of that start
//   ws.phone.name    what it's called: the agent's or the preset's name, or a tab's of its own (a spec's)
//
// Any program on this Mac can write a label. So a workspace's id in one is only compared with those there are, never used
// as a path, and whatever isn't written exactly so is no label.

const WHO = "ws.phone", NAME = "ws.phone.name";
const LONGEST = 296; // of a name, as the list on the phone has them
const IS = /^([^/\p{Cc}\p{Cs}]{1,255})\/(p[0-9a-f]{10})\/([0-9a-f]{16})$/u;

// The labels for terminal.run. space, tab: the ids of where it goes in the window. Throws when they'd be none: a session
// nobody can place must not start.
export function labelsOf({ ws, phone, act, name, space, tab }) {
  if (!space || !tab) throw new Error("no labels for that start");
  return labelsWith({ ws, phone, act, name }, { "herdr.space": space, "herdr.tab": tab, "herdr.seen": "0" });
}
// The same for one that goes elsewhere than into a tab of its folder's space: its own labels as they are, and these two, which
// nothing in there takes the place of: by them alone a start is found again.
export function labelsWith({ ws, phone, act, name }, its) {
  const labels = { ...its, [WHO]: `${ws}/${phone}/${act}`, [NAME]: name };
  if (!startOf(labels)) throw new Error("no labels for that start");
  return labels;
}

// { ws, phone, act, name }, or null for a terminal that no phone started.
export function startOf(labels) {
  const who = labels?.[WHO], name = labels?.[NAME], m = typeof who === "string" ? IS.exec(who) : null;
  if (!m || m[1] === "." || m[1] === ".." || typeof name !== "string" || !name.trim() || name.length > LONGEST || /[\p{Cc}\p{Cs}]/u.test(name)) return null;
  return { ws: m[1], phone: m[2], act: m[3], name };
}
