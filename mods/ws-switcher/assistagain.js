// A task's first message read once more by assistant/again.mjs, with no lock held while it's read: when Start opens
// (assistant.js), and before a reply when only its start was kept (assistreply.js). The mark in the task's texts keeps every
// window from reading it twice; what was found before stays until something better is.
import { AGAIN_RUN_MS, MESSAGE_MAX, long, putRow, refKey, wantsAgain } from "./assistfacts.js";

// What again.mjs says of it, or null. mods: the folder the mods are in.
export async function runAgain(exec, mods, a, id) {
  try {
    const r = await exec("sh", ["-c", 'unset NODE_DEBUG; exec node "$@"', "sh", `${mods}/ws-switcher/assistant/again.mjs`, a.ws, a.id, id], { timeout: AGAIN_RUN_MS - 30e3 });
    return JSON.parse(String(r.stdout ?? "").trim().split("\n").pop());
  } catch { return null; }
}
// read(): runAgain's answer. Nothing happens when it was read not long ago, or is being read (assistfacts wantsAgain).
export async function readFirst(files, a, id, read) {
  const note = (fn) => files.editTasks(a, async (file) => {
    const r = Object.hasOwn(file.tasks, id) ? file.tasks[id] : null, body = r ? (await files.bodies(a, [r]))[id] : null, next = body ? fn(r, body) : null;
    // Not a change of the task: the Start card that asked stays good.
    return next ? { file: putRow(file, { ...r, body: r.body + 1 }), bodies: { [id]: { ...body, again: next } } } : null;
  });
  let mark = null;
  await note((r, body) => {
    const now = Date.now(), key = r.refs?.[0] ? refKey(r.refs[0]) : null, src = (a.sources ?? []).find((s) => s.id === r.refs?.[0]?.source);
    if (!wantsAgain(r, body, src, now)) return null;
    return (mark = { state: null, text: "", at: null, ...(body.again?.key === key ? body.again : {}), key, reading: now });
  });
  if (!mark) return;
  const got = await read();
  // Kept as long as the task has that message, also when Start was pressed meanwhile: what the agent was told isn't touched.
  await note((r, body) => {
    if (body.again?.reading !== mark.reading || refKey(r.refs[0]) !== mark.key) return null;
    const good = got?.key === mark.key && ["same", "edited", "gone"].includes(got.state), known = ["edited", "gone"].includes(mark.state);
    return { key: mark.key, state: good ? got.state : known ? mark.state : "unknown", text: good ? long(got.text, MESSAGE_MAX) : mark.text, at: Date.now(), reading: null };
  });
}
