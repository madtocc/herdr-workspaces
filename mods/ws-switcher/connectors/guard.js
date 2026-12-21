// What holds a read run to its task (claude.js readRun uses it on every run; each service's module names its rules).
// Allowing tools by name isn't enough: text a tool returns could steer the model to call an allowed tool on something
// that wasn't picked, and to list the result under the picked one. So:
//   - every tool call's input is compared with the task's rules as it's made (strayCall): a tool, a conversation, a thread,
//     a search, a label, a message, a calendar, an event or a page token the task doesn't name stops the run there;
//   - every item the run lists must be in what the tools really returned for that very resource (Ledger.has): one listed
//     under another resource, or made up, rejects the whole answer;
//   - what the run leaves out or words differently is told from the raw answers as well (each service's module): a message
//     or event it didn't list, a page it didn't follow.
// Pure: nothing is kept, logged or shown. A run's ledger holds what its tools returned, in memory, until its answer is checked.
//
// A rule: { tool: "slack_read_channel", args: { channel_id: "C…" }, page: "cursor", loose: { limit: 100 } }
//   args   the arguments the call must have, exactly: a value, or a test (value, input, ledger) => boolean
//   page   the argument that asks for a next page: its value must be one an earlier page of the same call returned
//   loose  arguments that name no resource (a page's size, a format): may be left out, and a number may only be lower
//   opt    arguments that may be added: { calendarId: (v) => v === "primary" }

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const blank = (v) => v === undefined || v === null || v === "";
const NUM = /^\d{1,12}(\.\d{1,6})?$/, TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;

// The same value: as text; a short number or a Slack ts as a number; a date and time as the instant it names; a list as
// the same words in any order.
export function same(v, want) {
  if (Array.isArray(want)) {
    let list = v;
    if (typeof v === "string") { try { list = JSON.parse(v); } catch { return false; } }
    return Array.isArray(list) && list.length === want.length && want.every((w) => list.includes(w)) && list.every((x) => want.includes(x));
  }
  if (typeof v === "object") return false;
  const a = String(v), b = String(want);
  if (a === b) return true;
  if (NUM.test(a) && NUM.test(b)) return Number(a) === Number(b);
  return TIME.test(a) && TIME.test(b) && Date.parse(a) === Date.parse(b);
}

// What a tool returned: { text: the texts of its answer, and of the JSON inside them, a line each; objects: that JSON's
// objects, so an item's fields can be compared with the very object its id came in }.
export function unpack(content) {
  const out = [], objects = [];
  const walk = (v, depth) => {
    if (typeof v === "string") {
      const s = v.trim();
      if (depth < 6 && (s.startsWith("{") || s.startsWith("["))) { try { walk(JSON.parse(s), depth + 1); return; } catch { /* text */ } }
      out.push(v);
    } else if (typeof v === "number" || typeof v === "boolean") out.push(String(v));
    else if (Array.isArray(v)) for (const x of v) walk(x, depth);
    else if (obj(v)) { objects.push(v); for (const x of Object.values(v)) walk(x, depth); }
  };
  const blocks = Array.isArray(content) ? content.map((x) => (obj(x) && typeof x.text === "string" ? x.text : x)) : content;
  walk(blocks, 0);
  return { text: out.join("\n"), objects };
}
// Whether a text holds an id as a word of its own (never as a part of a longer one). Case counts, except for addresses.
export function holds(text, id, { fold = false } = {}) {
  const t = fold ? text.toLowerCase() : text, w = fold ? String(id).toLowerCase() : String(id);
  if (!w) return false;
  // An address isn't in a longer one: "alex@example.com" isn't in "x.alex@example.com" or "alex@example.com.br".
  const mail = w.includes("@"), before = mail ? /[A-Za-z0-9_.%+-]/ : /[A-Za-z0-9_]/, after = mail ? /^(?:[A-Za-z0-9_-]|\.[A-Za-z0-9])/ : /^[A-Za-z0-9_]/;
  for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) {
    if (!before.test(t[i - 1] ?? " ") && !after.test(t.slice(i + w.length, i + w.length + 2))) return true;
  }
  return false;
}

// The calls a run made and what each returned: [{ id, tool, input, text, objects, isError, done }].
export class Ledger {
  constructor() { this.calls = []; }
  add(id, tool, input) { this.calls.push({ id, tool, input: obj(input) ?? {}, text: "", objects: [], isError: false, done: false }); }
  result(id, content, isError) {
    const c = this.calls.find((x) => x.id === id && !x.done);
    if (c) Object.assign(c, { ...unpack(content), isError: Boolean(isError), done: true });
  }
  // The answered calls of a tool (one name or several) whose input passes the test.
  of(tool, test = () => true) { const names = [tool].flat(); return this.calls.filter((c) => c.done && names.includes(c.tool) && test(c.input)); }
  // The objects with that id those calls returned (none when the connector doesn't answer in JSON).
  objects(id, tool, test, key = "id") { return this.of(tool, test).filter((c) => !c.isError).flatMap((c) => c.objects.filter((o) => String(o[key] ?? "") === id)); }
  // Whether one of those calls returned the id.
  has(id, tool, test, opts) { return this.of(tool, test).some((c) => !c.isError && holds(c.text, id, opts)); }
}

// What a run leaves out is judged on the raw answers too. Only an answer's own fields count here, never JSON that came
// inside a message's or an event's text.
// The answer's own object (inside one that only wraps it in a text), or null when it isn't JSON.
export function outer(c) {
  const o = c?.objects[0] ?? null, only = o ? Object.values(o) : [];
  return only.length === 1 && typeof only[0] === "string" && only[0].trim().startsWith("{") && c.objects[1] ? c.objects[1] : o;
}
// Whether the calls of one list left a next page unread: a nextPageToken no later call asked with.
export function pagesLeft(calls) {
  const used = calls.map((c) => String(c.input.pageToken ?? ""));
  return calls.some((c) => {
    if (c.isError) return false;
    const o = outer(c), token = o ? o.nextPageToken : /next_?page_?token\W{1,6}([\w=+/-]{4,})/i.exec(c.text)?.[1];
    return !blank(token) && !used.includes(String(token));
  });
}

const known = (input) => Object.entries(input).filter(([, v]) => !blank(v));
// Two calls are pages of one list: the same arguments apart from the page's token and the loose ones.
const samePages = (rule, a, b) => {
  const keep = (x) => known(x).filter(([k]) => k !== rule.page && !(k in (rule.loose ?? {}))).sort(([p], [q]) => (p < q ? -1 : 1));
  const x = keep(a), y = keep(b);
  return x.length === y.length && x.every(([k, v], i) => k === y[i][0] && same(v, y[i][1]));
};
function fits(rule, input, ledger) {
  const args = rule.args ?? {}, loose = rule.loose ?? {}, opt = rule.opt ?? {};
  const passes = (want, v) => (typeof want === "function" ? want(v, input, ledger) === true : same(v, want));
  // A page's token replaces the one the task may start from; everything else the task names must be there.
  const paged = rule.page && !blank(input[rule.page]) && ledger.of(rule.tool, (i) => samePages(rule, i, input)).some((c) => !c.isError && c.text.includes(String(input[rule.page])));
  for (const [k, want] of Object.entries(args)) {
    if (k === rule.page && paged) continue;
    if (blank(input[k]) || !passes(want, input[k])) return false;
  }
  for (const [k, v] of known(input)) {
    if (k in args) continue;
    if (k === rule.page) { if (!paged) return false; continue; }
    if (k in loose) { if (typeof loose[k] === "number" && !(Number(v) <= loose[k])) return false; continue; }
    if (!(k in opt) || !passes(opt[k], v)) return false;
  }
  return true;
}
// Why a tool call isn't the task's, in fixed words, or null when it is. tool: its name without the connector's prefix
// (null: not one of the connector's).
export function strayCall(rules, tool, input, ledger) {
  const mine = rules.filter((r) => r.tool === tool);
  if (!mine.length) return "it called a tool its task doesn't name";
  return mine.some((r) => fits(r, obj(input) ?? {}, ledger)) ? null : `it called ${tool} for something its task doesn't name`;
}
