// What a waiting agent asks, read from its screen, and sending an answer into it. Used by the assistant's tasks
// (assistwork.js, assistant.js) and by the Reply of the bell and Needs you (main.js bellReply): both send through sendReply.
//
// questionOf takes the agent's own words: its last message, or the question of the menu it shows with its options. The
// frame, the text and the hints of its input box, what the person told it and its tool calls are left out. It knows how
// Claude Code, Codex, Antigravity and Pi draw them; another program's screen is its last rows. Pure but for sendReply.
import { screenLines, isMenuScreen, claimReply, hcWhy, MENU_NOTE, REPLY_MAX } from "./notif.js";

const RULE = /^─{20,}\s*$/, ANY_RULE = /^\s{0,2}[─━]{20,}\s*$/;
const PROMPT = /^[❯›>](?:\s+(?!\d{1,2}[.)]\s)|$)/;     // what the person typed, or is typing
const MARK = /^[⏺●•]\s+/;                              // a message or a tool call of the agent's
const TOOL_ROW = /^\s*[⎿└▸]|\(ctrl\+o to expand\)|^\s*\+ Show details/;
const STATUS = /^\s*[✻✽✶✳✢·]\s+\S.*(?:\d+s\b|…)|^\s*─*\s*Worked for \d|^\s{40}|^•\s+Working \(/;
const HINT = /[↑↓].*(?:navigate|select)|\benter\b.*(?:select|submit|confirm)|\besc(?:ape)?\b.*(?:to |cancel|skip|go back)|\bctrl\+\w|\bshift\+tab\b|\btab to\b/i;
const FOOT = 4;              // the most rows a program's own foot has under its input box
const said = (l) => Boolean(l.trim());

// The rows without the input box and what's under it: { rows, box }. box false: none was found, so a menu may be in front.
function withoutBox(rows) {
  const rules = rows.flatMap((l, i) => (RULE.test(l) ? [i] : [])), last = rules.at(-1) ?? -1, first = rules.at(-2) ?? -1;
  const foot = (i) => { const l = rows.slice(i + 1).filter(said); return l.length <= FOOT && !isMenuScreen(l); };
  if (first >= 0 && foot(last)) {
    const inside = rows.slice(first + 1, last);
    // Pi draws its questions where its box is.
    return isMenuScreen(inside) ? { rows: inside, box: false, own: true } : { rows: rows.slice(0, first), box: true };
  }
  const at = rows.findLastIndex((l) => PROMPT.test(l));   // Codex: a box without a frame
  return at >= 0 && foot(at) ? { rows: rows.slice(0, at), box: true } : { rows, box: false };
}
// Paragraphs: rows with none empty between them.
function paragraphs(rows) {
  const out = [];
  let open = false;
  for (const l of rows) { if (!said(l)) { open = false; continue; } if (open) out.at(-1).push(l); else out.push([l]); open = true; }
  return out;
}
const fold = (list) => {
  const rows = list.flatMap((p, i) => (i ? ["", ...p] : p)).map((l) => l.replace(/[\u2500-\u257f\u2580-\u259f]+/g, " ").trimEnd());
  const pad = Math.min(...rows.filter(said).map((l) => /^\s*/.exec(l)[0].length));
  return rows.map((l) => l.slice(Number.isFinite(pad) ? pad : 0)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
};

// { text, menu }: what it asks, and whether that's a menu, which only its own terminal can answer.
export function questionOf(screen, max = 2000) {
  const all = screenLines(screen), { rows, box, own } = withoutBox(all);
  const lastRule = own ? -1 : rows.findLastIndex((l) => ANY_RULE.test(l));
  // After the last thing the person told it, when there's something after it.
  const told = (list) => { const i = list.findLastIndex((p) => (box ? p.some((l) => PROMPT.test(l)) : PROMPT.test(p[0]))); return i >= 0 && i < list.length - 1 ? list.slice(i + 1) : list; };
  const since = told(paragraphs(rows));
  // With its input box there, numbered lines alone are a list in its message, and what the person told it is no menu.
  const menu = box ? isMenuScreen(since.flat().map((l) => l.replace(/^(\s*)\d{1,2}[.)]\s+/, "$1"))) : isMenuScreen(all);
  let list = since;
  if (menu) {
    const under = lastRule >= 0 ? paragraphs(rows.slice(lastRule + 1)) : [];
    list = under.length ? under : since;
    const at = list.findLastIndex((p) => MARK.test(p[0]) || p.some((l) => TOOL_ROW.test(l)));
    if (at >= 0 && at < list.length - 1) list = list.slice(at + 1);
    list = list.map((p) => p.filter((l) => !HINT.test(l) || /^\s*(?:[❯›>→]\s*)?\d{1,2}[.)]\s/.test(l))).filter((p) => p.length);
  } else {
    list = list.map((p) => p.filter((l) => !STATUS.test(l) && !ANY_RULE.test(l))).filter((p) => p.length);
    const tool = (i) => { const n = list.findIndex((p, j) => j > i && MARK.test(p[0])); return list.slice(i, n < 0 ? undefined : n).flat().some((l) => TOOL_ROW.test(l)); };
    const at = list.findLastIndex((p, i) => MARK.test(p[0]) && !tool(i));
    if (at >= 0) list = list.slice(at).map((p, i) => (i ? p : [p[0].replace(MARK, (m) => " ".repeat(m.length)), ...p.slice(1)]));
    // Pi marks none of its messages: what comes after its last tool call.
    else { const t = list.findLastIndex((p) => p.some((l) => TOOL_ROW.test(l) || /^\s*Took [\d.]+m?s$/.test(l) || /^\s*(?:\$|✓) /.test(l))); if (t >= 0 && t < list.length - 1) list = list.slice(t + 1); }
  }
  let text = fold(list) || fold(paragraphs(rows));
  if (text.length > max) { const cut = text.slice(1 - max), n = cut.indexOf("\n"); text = `…${n >= 0 && n < 300 ? cut.slice(n + 1) : cut}`; }
  return { text, menu };
}

// An answer on a task that came too late.
export const ASKS_NEW = "Its question changed, so your answer wasn't sent. This is what it asks now.", WENT_ON = "It went on by itself, so your answer wasn't sent";
export const CHANGED_NOTE = "Its screen changed since you read it. Read it again, then send.";
// An answer typed into a waiting agent: its whole screen is read again (hc read --lines 0: the screen alone), and only while
// same(screen) says it's still what the person read, and it isn't a menu, is the text typed in (hc send --force: a waiting
// agent is blocked, and hc only types into one when told to, once its screen has been read). A menu takes hc's Enter as a
// pick of its lit option ("Yes") whatever was pasted, so it's refused (menu). One answer in flight per agent (sending: a
// Set): hc send can wait up to a minute for a person's draft, and a second press meanwhile would type twice. "--" first, so
// a text that starts with "-" isn't an option. { state: "done" | "failed", why, screen? }, screen when it was refused for it.
export async function sendReply({ hc, sending, address, text, same = () => true, menu = isMenuScreen }) {
  const to = String(address ?? "").trim(), words = String(text ?? "").trim(), failed = (why, screen) => ({ state: "failed", why, ...(screen ? { screen } : {}) });
  if (!to || to.startsWith("-") || !words || words.length > REPLY_MAX) return failed("That can't be sent from here.");
  if (!claimReply(sending, to)) return failed("Still sending the last reply.");
  try {
    const read = await hc(["read", "--lines", "0", "--", to]);
    if (read.code !== 0) return failed(`Couldn't read its screen: ${hcWhy(read)}`);
    const screen = screenLines(read.stdout);
    if (menu(screen)) return failed(MENU_NOTE, screen);
    if (!same(screen)) return failed(CHANGED_NOTE, screen);
    const sent = await hc(["send", "--force", "--", to, words]);
    if (sent.code !== 0) return failed(`Couldn't send it: ${hcWhy(sent)}`);
    return { state: "done", why: null };
  } finally { sending.delete(to); }
}
