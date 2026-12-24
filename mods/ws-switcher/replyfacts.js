// What an agent said last, whole and as written, for the Agents menu's Copy last reply
// (reply.js reads the transcript's end; no imports here, so node can test it).
//
// "Last" is its newest message with words in it, whatever came after: a tool call it
// made since, or a prompt it hasn't answered yet, leaves the words before it the last
// reply. One Claude message's text blocks are lines of their own with the message's id,
// so the blocks of the newest one are joined. Claude's own stand-ins ("<synthetic>": an
// API error, "No response requested.") and a sub-agent's lines are left out.
//
// kind: claude, pi or agy; text: the transcript's last piece (JSON lines, the first one
// maybe cut). Null when it holds no reply.

const lines = (text) => String(text ?? "").split("\n").flatMap((l) => {
  if (!l.trim()) return [];
  try { const o = JSON.parse(l); return o && typeof o === "object" ? [o] : []; } catch { return []; }
});

const words = (s) => (typeof s === "string" && s.trim() ? s : null);

function claude(text) {
  let said = null, saidId = null;
  for (const o of lines(text)) {
    if (o.type !== "assistant" || o.isSidechain || o.message?.model === "<synthetic>") continue;
    const id = o.message?.id ?? null;
    const parts = (Array.isArray(o.message?.content) ? o.message.content : [])
      .filter((c) => c?.type === "text" && words(c.text)).map((c) => c.text);
    if (!parts.length) continue;
    const joined = parts.join("\n\n");
    said = said !== null && id && id === saidId ? `${said}\n\n${joined}` : joined;
    saidId = id;
  }
  return said;
}

function pi(text) {
  let said = null;
  for (const o of lines(text)) {
    if (o.type !== "message" || o.message?.role !== "assistant") continue;
    const parts = (Array.isArray(o.message.content) ? o.message.content : [])
      .filter((x) => x?.type === "text" && words(x.text)).map((x) => x.text);
    if (parts.length) said = parts.join("\n\n");
  }
  return said;
}

function agy(text) {
  let said = null;
  for (const o of lines(text)) if (o.type === "PLANNER_RESPONSE" && words(o.content)) said = o.content;
  return said;
}

const READERS = { claude, pi, agy };

// The agents whose last reply can be read: those whose transcript the list finds.
export const replyKinds = new Set(Object.keys(READERS));

// At most this many characters (UTF-16 units, as JS counts them) go to the clipboard.
export const REPLY_MAX = 100000;

// { text, cut }: the reply, cut to REPLY_MAX (never inside an emoji's pair) with cut true
// when it was longer. Null when there's none.
export function lastReply(kind, text) {
  const said = READERS[kind]?.(text) ?? null;
  if (!said) return null;
  const trimmed = said.replace(/^\s*\n/, "").replace(/\s+$/, "");
  if (!trimmed) return null;
  if (trimmed.length <= REPLY_MAX) return { text: trimmed, cut: false };
  const high = trimmed.charCodeAt(REPLY_MAX - 1);
  return { text: trimmed.slice(0, high >= 0xd800 && high <= 0xdbff ? REPLY_MAX - 1 : REPLY_MAX), cut: true };
}

// The toast's line: the reply's start on one line, cut with "…".
export function replyStart(s, max = 90) {
  const one = String(s ?? "").replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
}
