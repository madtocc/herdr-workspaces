// Colours for code on a phone: how long each stretch of a line is and what it is, never the text itself. They're made from
// the whole text, or a part from the middle of a long remark would be coloured as code.
//
// One line's colours are runs, <length><kind>: "5k5.3s.4c" is `const a = "x" // y`. The length counts as JavaScript does
// and is left out when it's 1; the plain end of a line is left out too.
//   k keyword   s string   c remark   n number, true, null   f a function's name, a heading   t type, built-in
//   a property, attribute, variable   g tag, CSS selector   m annotation, directive   . plain
//
// The work is done in a thread (colourthread.js), one text after another. Nothing here holds the program open.

import { Worker } from "node:worker_threads";

export const LINES = 5000;           // over so many lines: none
const WIDE = 2000;                   // of a line: the colours of so many characters
const LIMIT = 3000, IDLE = 60_000;   // ms for one text; without work the thread ends
const KEPT = 8, MEMORY = 256;        // texts whose colours are kept; MB for the thread

// --- which language ---

const ENDINGS = {
  typescript: "ts tsx mts cts", javascript: "js jsx mjs cjs", kotlin: "kt kts", swift: "swift", bash: "sh bash zsh", sql: "sql", css: "css",
  xml: "html htm vue svelte svg xml", json: "json jsonc json5", yaml: "yaml yml", markdown: "md markdown", python: "py pyi", rust: "rs", go: "go",
};
const BY_ENDING = new Map(Object.entries(ENDINGS).flatMap(([language, all]) => all.split(" ").map((e) => [e, language])));
const SHELL_FILE = /^\.(profile|zshrc|zshenv|zprofile|zlogin|zlogout|bashrc|bash_profile|bash_login|bash_logout|bash_aliases)$/;
const SHELL_LINE = /^#!.*[/ ](ba|z)?sh(\s|$)/;

// By the file's name, else by its first line. Null: none of ours.
export function languageOf(path, firstLine = "") {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase(), dot = name.lastIndexOf(".");
  return (dot >= 0 && BY_ENDING.get(name.slice(dot + 1))) || (SHELL_FILE.test(name) || SHELL_LINE.test(firstLine) ? "bash" : null);
}

// --- the colours of a text ---

const KINDS = {
  keyword: "k", "variable.language": "k",
  string: "s", regexp: "s", char: "s", symbol: "s", link: "s", bullet: "k", code: "s",
  comment: "c", quote: "c", doctag: "c",
  number: "n", literal: "n", "variable.constant": "n",
  title: "f", function: "f", section: "f",
  "title.class": "t", type: "t", built_in: "t", class: "t",
  attr: "a", attribute: "a", property: "a", variable: "a", "template-variable": "a",
  tag: "g", name: "g", "selector-tag": "g", "selector-id": "g", "selector-class": "g", "selector-pseudo": "g", "selector-attr": "g",
  meta: "m",
};
// Plain on purpose: code inside a string isn't one.
const PLAIN = new Set(["subst", "params", "punctuation", "operator", "strong", "emphasis", "formula"]);
function kindOf(scope, outer) {
  if (!scope) return outer;
  const [first, second] = scope.split(".");
  if (PLAIN.has(first)) return ".";
  return KINDS[`${first}.${second}`] ?? KINDS[first] ?? outer;
}

// The colours of a text as one string, a piece for each line with ";" between them. A text highlight.js gives up on in the
// middle has fewer pieces than lines.
export function colorsOf(hljs, text, language) {
  const lines = [[]];
  let long = 0; // how much of this line has its colours
  const put = (words, kind) => words.split("\n").forEach((part, i) => {
    if (i) { lines.push([]); long = 0; }
    const n = Math.min(part.length, WIDE - long);
    if (!n) return;
    long += n;
    const row = lines.at(-1), last = row.at(-1);
    if (last?.[1] === kind) last[0] += n;
    else row.push([n, kind]);
  });
  const walk = (node, kind) => { for (const child of node.children) typeof child === "string" ? put(child, kind) : walk(child, kindOf(child.scope, kind)); };
  // Only "\n" ends a line here. highlight.js takes these for ends too, and in CSS it can make a second "\n" of a "\r".
  walk(hljs.highlight(text.replace(/[\r\u2028\u2029]/g, " "), { language, ignoreIllegals: true })._emitter.rootNode, ".");
  return lines.map((row) => { if (row.at(-1)?.[1] === ".") row.pop(); return row.map(([n, k]) => (n === 1 ? "" : n) + k).join(""); }).join(";");
}

// How many "\n" are in a text, or most + 1 when there are more.
function breaks(text, most) {
  let n = 0;
  for (let at = text.indexOf("\n"); at >= 0 && n <= most; at = text.indexOf("\n", at + 1)) n++;
  return n;
}

// --- asking for them ---

export class Colours {
  // log: (…words) => void. limit, idle: ms, for tests.
  constructor({ log = () => {}, limit = LIMIT, idle = IDLE } = {}) {
    Object.assign(this, { log, limit, idle, kept: new Map(), going: new Map(), queue: [], job: null, thread: null, rest: null, ended: false });
  }

  // key: the text's mark. text: a string, or a function that brings it. within: ms to wait, without it until it's done.
  // { lines: [the colours of each line] }, { later: true } while they're still being made (ask again with the same key), or
  // { none: "language" | "lines" | "slow" }. Throws what the function that brings the text throws.
  async lines({ key, path, text, within }) {
    const one = `${languageOf(path) ?? ""}\n${key}`; // the same text can be asked under two names
    const had = this.kept.get(one);
    if (had) { this.kept.delete(one); this.kept.set(one, had); return had; }
    let made = this.going.get(one);
    if (!made) {
      made = this.make(path, text).then((r) => { this.keep(one, r); return r; }).finally(() => this.going.delete(one));
      this.going.set(one, made);
    }
    if (within === undefined) return made;
    let timer;
    const late = new Promise((ok) => { timer = setTimeout(ok, within, { later: true }).unref(); });
    return Promise.race([made, late]).finally(() => clearTimeout(timer));
  }

  // Ends the thread. What's still being made comes to nothing, and nothing more is made.
  end() {
    this.ended = true;
    this.stop();
    this.next();
    this.kept.clear();
  }

  // --- its own ---

  keep(one, r) {
    if (this.ended) return;
    this.kept.set(one, r);
    if (this.kept.size > KEPT) this.kept.delete(this.kept.keys().next().value);
  }

  async make(path, text) {
    const whole = typeof text === "function" ? await text() : text;
    const end = whole.indexOf("\n"), language = languageOf(path, whole.slice(0, end < 0 ? 200 : Math.min(end, 200)));
    if (!language) return { none: "language" };
    const n = breaks(whole, LINES);
    if (n > LINES || (n === LINES && !whole.endsWith("\n"))) return { none: "lines" };
    const colours = await new Promise((done) => { this.queue.push({ text: whole, language, done }); this.next(); });
    if (colours === null) return { none: "slow" };
    const lines = colours.split(";");
    while (lines.length <= n) lines.push("");
    return { lines };
  }

  next() {
    if (this.ended) for (const j of this.queue.splice(0)) j.done(null);
    if (this.job || this.ended) return;
    clearTimeout(this.rest);
    const job = this.queue.shift();
    if (!job) { this.rest = setTimeout(() => this.stop(), this.idle).unref(); return; }
    this.job = job;
    job.timer = setTimeout(() => this.stop(), this.limit).unref();
    try {
      this.thread ??= this.start();
      this.thread.postMessage({ text: job.text, language: job.language });
    } catch (e) { this.log("colours:", e.code ?? "no thread"); this.stop(); }
  }

  start() {
    // Without the options this program was started with: some aren't allowed in a thread.
    const t = new Worker(new URL("./colourthread.js", import.meta.url), { execArgv: [], env: {}, resourceLimits: { maxOldGenerationSizeMb: MEMORY } });
    t.on("message", (colours) => { if (this.thread === t) this.finish(colours); });
    t.on("error", (e) => { if (this.thread === t) this.log("colours:", e.code ?? e.name); }); // never the words: they may hold some of the text
    t.on("exit", () => { if (this.thread === t) { this.thread = null; this.finish(null); } });
    t.unref();
    return t;
  }

  // Ends the thread, whatever it's doing: a text it's at gets no colours, the next one a new thread.
  stop() {
    clearTimeout(this.rest);
    const t = this.thread;
    this.thread = null;
    t?.terminate();
    this.finish(null);
  }

  finish(colours) {
    const job = this.job;
    if (!job) return;
    clearTimeout(job.timer);
    this.job = null;
    job.done(colours);
    this.next();
  }
}
