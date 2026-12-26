// What phones have open at this moment, by what their lines follow (gate.js): { phone, ws, what } for each, as looked.js takes
// it. History itself doesn't count, and neither does a search that only waits for names.

const AREAS = { files: "files", changes: "changes", chat: "chats" };

// lines: phone id -> its lines. ties: whose a conversation is (ties.js). phone(id): its record.
export function openNow({ lines, gate, ties, phone }) {
  const now = gate.look(), out = [];
  for (const [id, set] of lines) for (const line of set) {
    if (line.over || line.quiet() || !line.follows?.size) continue;
    const who = phone(id);
    for (const [call, { what, key }] of line.follows) {
      if (!who || !Object.hasOwn(AREAS, what) || !gate.by.get(call)?.follows) continue;
      const ws = what === "chat" ? wsOf(ties.may(key, now)) : now.on.find((d) => d.id === key && !d.error)?.id;
      if (ws !== undefined) out.push({ phone: who, ws, what: AREAS[what] });
    }
  }
  return out;
}
// null: it belongs to no workspace. undefined: a phone may not have it, or that can't be told now.
const wsOf = (c) => (c ? c.ws[0] ?? null : undefined);
