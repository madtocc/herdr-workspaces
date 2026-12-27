// One answer for one look. While no phone is there, the worker's look asks several times which workspaces are on, and each
// time every workspace.jsonc was looked at again. Inside oneLook() the first answer stands until it returns: that's one turn
// of the event loop, so whatever comes after an await reads the files again. With a phone there nothing is shared: what
// goes out to it, and what a switch ends, is asked of the files then and there.

let kept = null;

export function oneLook(shared, fn) {
  if (!shared || kept) return fn();
  kept = new Map();
  try { return fn(); } finally { kept = null; }
}

export function inLook(who, ask) {
  if (!kept) return ask();
  if (!kept.has(who)) kept.set(who, ask());
  return kept.get(who);
}
