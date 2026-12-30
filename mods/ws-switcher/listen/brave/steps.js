// What Herdr runs in AI Studio's speech page, one step at a time. The agent in the browser only says that a step should
// run: hook.js puts the code of the step that's due in its place, with the script's words in it. So the words spoken are
// the script's to the letter, the agent never reads them, and no other code runs in that tab.
//
// Each step answers with one line, HERDR:{json}: { ok, next } or { ok: false, stop: <code> } (WHY says it in words).
// "next" may be the step itself: a long one goes in pieces, since a hidden tab's timers are slow and a call can't take long.

export const PAGE = "https://aistudio.google.com/generate-speech";

export const WHY = {
  closed: ["Brave is closed", "Open Brave, then try again."],
  extension: ["Claude in Brave isn't connected", "Open the Claude extension in Brave and sign in, then try again."],
  signin: ["Brave isn't signed in to Google", "Sign in at aistudio.google.com in Brave, then try again."],
  human: ["Google wants to see that a person is there", "Open aistudio.google.com in Brave and answer it, then try again."],
  changed: ["AI Studio looks different from what Herdr knows", "Herdr needs an update for it."],
  offline: ["AI Studio couldn't be opened", "Check the internet connection, then try again."],
  tab: ["The tab in Brave was closed", "Leave it open until the voices are made, then try again."],
  moved: ["The tab in Brave went to another page", "Leave that tab alone until the voices are made, then try again."],
  lost: ["The browser stopped answering", "Try again."],
  words: ["AI Studio didn't take the script as it is", "Try again. If it stays like this, Herdr needs an update."],
  quota: ["AI Studio has no free use left for now", "Try again later, or tomorrow."],
  refused: ["AI Studio refused to make the voices", "Try again in a while."],
  slow: ["AI Studio took too long", "Try again."],
  download: ["The sound never arrived in Downloads", "Check that Brave saves downloads there without asking where, then try again."],
  sound: ["The file AI Studio gave isn't a sound", "Try again."],
  short: ["The sound AI Studio gave stops too early", "Try again."],
  two: ["Two new sounds came to Downloads, and Herdr can't tell which is this one", "Both are still there. Try again."],
  access: ["Herdr may not read your Downloads folder", "Allow it in System Settings > Privacy & Security > Files and Folders, then try again."],
  claude: ["The agent in the browser couldn't be started", "Try again."],
  plan: ["Claude's plan limit is reached", "Try again once it resets."],
  account: ["Claude isn't signed in", "Sign in to Claude, then try again."],
};

const PRELUDE = `
const say = (o) => "HERDR:" + JSON.stringify(o);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stop = (code) => say({ ok: false, stop: code });
const text = (e) => (e?.textContent ?? "").replace(/\\s+/g, " ").trim();
const seen = (e) => !!e && e.getClientRects().length > 0;
const areas = () => [...document.querySelectorAll('textarea[aria-label="Speech block text"]')];
const buttons = (root = document) => [...root.querySelectorAll("button")];
const blockOf = (t) => { let e = t; while (e && !buttons(e).some((b) => /^Speaker \\d/.test(text(b)))) e = e.parentElement; return e; };
const setText = (t, v) => { t.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(t, v);
  t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); };
const until = async (f, ms) => { const end = Date.now() + ms; for (;;) { const v = f(); if (v) return v; if (Date.now() > end) return null; await sleep(200); } };
const wrongPlace = () => (/(^|\\.)accounts\\.google\\./.test(location.host) ? "signin" : /^chrome-error:/.test(location.protocol) || location.origin === "null" ? "offline" : location.origin !== "https://aistudio.google.com" ? "changed" : null);
const human = () => [...document.querySelectorAll("iframe")].some((f) => seen(f) && f.offsetHeight > 120 && /recaptcha|challenge/i.test(f.src + f.title));
// Nothing is played out loud: an element is paused as it starts, and what the page plays as it comes in goes to a mute one.
if (!window.__herdrQuiet) {
  window.__herdrQuiet = true;
  document.addEventListener("play", (e) => { e.target.muted = true; e.target.pause(); }, true);
  const connect = AudioNode.prototype.connect, mute = new WeakMap();
  AudioNode.prototype.connect = function (to, ...more) {
    if (!(to instanceof AudioDestinationNode)) return connect.call(this, to, ...more);
    if (!mute.has(to)) { const g = to.context.createGain(); g.gain.value = 0; connect.call(g, to); mute.set(to, g); }
    connect.call(this, mute.get(to), ...more);
    return to;
  };
}
// What the page has to say in its notices, one text each.
const notices = () => [...document.querySelectorAll('[role="alert"],[role="status"],.mat-mdc-snack-bar-container,ms-callout,.error,[class*="error-message"]')].filter(seen).map(text).filter(Boolean);
const LIMIT = /quota|rate limit|limit reached|too many requests/i, REFUSED = /failed|error|blocked|went wrong|could ?n[o']t|unable to|try again/i;
const running = () => buttons().some((b) => seen(b) && /\\bStop$/.test(text(b)));
const named = (re, icon) => buttons().find((b) => seen(b) && !b.disabled && (re.test(b.getAttribute("aria-label") ?? "") || text(b) === icon));
const download = () => named(/^download\\b/i, "download");
// What happens from Run on, also between two calls: whether Stop was there, since when it's gone, and each new notice.
// One that was there before Run says nothing about this speech.
const note = () => { const w = window.__herdrWatch; if (!w) return;
  if (running()) { w.ran = true; w.gone = null; } else if (w.ran) w.gone ??= Date.now();
  for (const t of notices()) if (!w.old.includes(t) && !w.said.some((x) => x.t === t) && w.said.length < 20) w.said.push({ t, at: Date.now() }); };
const quiet = () => document.querySelectorAll("audio,video").forEach((a) => { a.muted = true; a.pause(); });
`;

const BODY = {
  // The page is there and has room for the script: a new dialog, opened from the start page.
  look: () => `
const off = wrongPlace();
if (off) return stop(off);
else {
  const card = () => [...document.querySelectorAll('[role="button"],button')].find((b) => /Create new dialog/i.test(text(b)));
  const there = await until(() => areas().length || card() || human() || wrongPlace(), 12000);
  if (human()) return stop("human");
  else if (wrongPlace()) return stop(wrongPlace());
  else if (!there) return stop([...document.querySelectorAll("a,button")].some((b) => seen(b) && /^sign in$/i.test(text(b))) ? "signin" : "changed");
  else { if (!areas().length) { card().click(); await until(() => areas().length, 5000); }
    if (!areas().length) return stop("changed");
    window.__herdrMine = true; return say({ ok: true, next: "blocks" }); }
}`,
  // As many blocks as turns, and each turn's words in its own.
  blocks: (p) => `
const turns = ${JSON.stringify(p.turns.map((t) => t.text))};
const end = Date.now() + 9000;
const add = () => buttons().find((b) => /Add speech block/i.test(text(b)) && !b.disabled);
let bad = null;
while (areas().length < turns.length && Date.now() < end) { const n = areas().length; const b = add(); if (!b) { bad = "changed"; break; } b.click(); if (!await until(() => areas().length > n, 3000)) { bad = "changed"; break; } }
if (bad) return stop(bad);
else if (areas().length < turns.length) return say({ ok: true, next: "blocks" });
else if (areas().length > turns.length) return stop("changed");
else { areas().forEach((t, i) => { if (t.value !== turns[i]) setText(t, turns[i]); }); await sleep(300);
  const who = areas().map((t) => /^Speaker (\\d)/.exec(text(blockOf(t) && buttons(blockOf(t)).find((b) => /^Speaker \\d/.test(text(b)))))?.[1]);
  const want = ${JSON.stringify(p.turns.map((t) => (t.voice === "author" ? "1" : "2")))};
  return areas().every((t, i) => t.value === turns[i]) && who.every((w, i) => w === want[i]) ? say({ ok: true, next: "styles" }) : stop("words"); }`,
  // How each block is said. A block that has its style already is passed over, so the step can go in pieces.
  styles: (p) => `
const styles = ${JSON.stringify(p.turns.map((t) => p.styles[t.voice]))};
const box = () => [...document.querySelectorAll("textarea")].find((t) => /Describe the voice style/i.test(t.placeholder));
const shut = async () => { document.querySelector(".cdk-overlay-backdrop")?.click(); await until(() => !box(), 1500); };
const end = Date.now() + 9000;
const done = (window.__herdrStyled ??= new Set());
let bad = null, i = 0;
for (; i < styles.length && Date.now() < end; i++) {
  if (done.has(i)) continue;
  const block = blockOf(areas()[i]);
  const b = block && buttons(block).filter((x) => !/^Speaker \\d/.test(text(x))).find((x) => /^\\s*Style/.test(text(x)) || /^\\s*Style/.test(x.getAttribute("aria-label") ?? ""));
  if (!b) { bad = "changed"; break; }
  b.click();
  const t = await until(box, 3000);
  if (!t) { bad = "changed"; break; }
  setText(t, styles[i]); await sleep(100);
  t.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
  await sleep(150); await shut(); done.add(i);
}
return bad ? stop(bad) : say({ ok: true, next: done.size < styles.length ? "styles" : "run" });`,
  // The words are looked at once more, and only then sent.
  run: (p) => `
const turns = ${JSON.stringify(p.turns.map((t) => t.text))};
const b = buttons().find((x) => /^Run\\b/.test(text(x)) && seen(x));
if (areas().length !== turns.length || !areas().every((t, i) => t.value === turns[i])) return stop("words");
else if (!b || b.disabled) return stop(LIMIT.test(notices().join(" ")) ? "quota" : "changed");
else {
  window.__herdrWatch = { at: Date.now(), ran: false, gone: null, old: notices(), said: [] };
  new MutationObserver(note).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
  b.click(); await until(() => { note(); quiet(); }, 4000);
  return say({ ok: true, next: "wait" });
}`,
  // The page plays the speech while it's still being made, and has only a sound of no length to show for it. It's done
  // when its Stop was there, has been gone for two seconds in a row, and Download can be pressed.
  wait: () => `
const w = window.__herdrWatch;
if (!w) return stop("moved");
const since = (t) => Date.now() - t, said = () => w.said.map((x) => x.t).join(" ");
// Once Stop is gone, what was said long before didn't end the speech.
const last = () => w.said.filter((x) => w.gone === null || x.at >= w.gone - 5000).map((x) => x.t).join(" ");
const reason = (t) => (LIMIT.test(t) ? "quota" : REFUSED.test(t) ? "refused" : null);
const idle = () => !w.ran || w.gone !== null;
const why = () => human() ? "human" : !idle() ? null : reason(last()) ? reason(last())
  // Run did nothing: what stood there before may say why.
  : !w.ran && since(w.at) > 15000 && LIMIT.test(notices().join(" ")) ? "quota" : !w.ran && since(w.at) > 60000 ? "slow"
  : w.ran && since(w.gone) > 20000 && !download() ? reason(said()) ?? "changed" : null;
const made = () => w.ran && w.gone !== null && since(w.gone) >= 2000 && !!download();
const a = await until(() => { quiet(); note(); return made() || why(); }, 9000);
quiet();
// What the page showed goes along in plain letters, for the run's log.
const saw = (buttons().filter(seen).map(text).filter((t) => t && t.length < 30).slice(-10).join(", ") + " | " + said()).replace(/[^\\w .,|%-]/g, " ").slice(0, 400);
const code = why();
return code ? say({ ok: false, stop: code, saw }) : say({ ok: true, next: a && made() ? "save" : "wait", saw });`,
  // The page's own Download, pressed once: it takes the page about seven seconds to make the file (downloads.js finds it).
  save: () => `
if (window.__herdrPressed) return say({ ok: true, next: "close" });
if (running()) { note(); return say({ ok: true, next: "wait" }); }
named(/^pause\\b/i, "pause_circle")?.click();
const b = download();
if (!b) return stop("changed");
else { window.__herdrPressed = true; b.click(); await sleep(1500); return say({ ok: true, next: "close" }); }`,
};
export const STEPS = Object.keys(BODY);
// After the first step the tab has to be the one that step left: the person may have gone elsewhere in it, or to another
// dialog. Nothing is pressed there.
const MINE = (step, p) => (step === "look" ? "" : `
const away = wrongPlace();
if (away === "signin" || away === "offline") return stop(away);
if (away || !window.__herdrMine) return stop("moved");
${step === "blocks" ? "" : `if (areas().length && !areas().some((t) => ${JSON.stringify(p.turns.map((t) => t.text))}.includes(t.value))) return stop("moved");`}`);
export const codeOf = (step, plan) => `await (async () => {${PRELUDE}${MINE(step, plan)}
${BODY[step](plan)}
})()`;

// The step's answer in what a tool returned (text pieces, wherever they sit), or null.
export function answerIn(response) {
  const m = /HERDR:(\{[^\n]*?\})(?=["'\n]|$)/.exec(textIn(response));
  if (!m) return null;
  for (const t of [m[1], m[1].replace(/\\"/g, '"')]) try { return JSON.parse(t); } catch { /* the other way */ }
  return null;
}
export function textIn(r) {
  if (typeof r === "string") return r;
  if (Array.isArray(r)) return r.map(textIn).join("\n");
  if (r && typeof r === "object") return "text" in r ? textIn(r.text) : textIn(r.content ?? r.output ?? r.error ?? Object.values(r));
  return "";
}
// The tabs a tab list names, or null when it isn't one.
export function tabsIn(response) {
  const s = textIn(response), i = s.indexOf("{\"availableTabs\"");
  if (i >= 0) { const line = s.slice(i).split("\n")[0]; try { return JSON.parse(line).availableTabs.map((t) => t.tabId); } catch { /* the words below */ } }
  return /no (tab|mcp tab) group|no tabs|createIfEmpty/i.test(s) ? [] : null;
}
export const newTabIn = (response) => { const m = /Tab ID: (\d+)/i.exec(textIn(response)); return m ? Number(m[1]) : null; };
