// check-copies.mjs: the package's own checks that need JavaScript (scripts/check.sh runs it, with the shell ones).
// Plain Node 20.6+, no packages, offline; reads only this repo. One line per failure, `check: <what> — <fix>`,
// and exit 1 when any failed. Every check runs, so one run shows everything.
//
//   node scripts/check-copies.mjs            # all checks
//   node scripts/check-copies.mjs --notes    # also list same-name equal files that scripts/copies.txt doesn't name
//
//  1  byte copies (scripts/copies.txt), floating-file openers, the mirrored presets
//  2  copies that can't be byte copies (a pure file holds the same rule under another name): compared by running them
//  3  copies inside main.js files (they import herdr, so they're compared as text)
//  4  look constants: MARK, PALETTE, the demo colours in the drawing, the sidebar footer's height
//  7  examples: skills' and presets' front matter, no model ids; the ready-made automations load and are counted right
//  8a every pure file loads under plain Node
//  12 every workspaces.* shared key is listed at the top of ws-switcher/main.js
//  17 clock-skew-safe click/confirm guards (tooSoon unit test + naive 300/500ms ratchet)
//  18 layouts/workspaces.json ships the bottom terminal panel clean: hidden, on its placeholder, no terminal address
//  23 static JS checks: relative static imports resolve, and no class defines two methods of the same name
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, basename, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const NOTES = process.argv.includes("--notes");
const at = (p) => join(root, p);
const read = (p) => readFileSync(at(p), "utf8");
const exists = (p) => existsSync(at(p));
const load = (p) => import(pathToFileURL(at(p)).href);
const walk = (d) => readdirSync(at(d)).flatMap((n) => {
  const p = `${d}/${n}`;
  return statSync(at(p)).isDirectory() ? walk(p) : [p];
});
const mods = readdirSync(at("mods")).filter((n) => n.startsWith("ws-") && statSync(at(`mods/${n}`)).isDirectory()).sort();
const modJs = walk("mods").filter((p) => p.endsWith(".js"));

let failures = 0, passed = 0, total = 0;
const fail = (what, fix) => { failures++; console.log(`check: ${what} — ${fix}`); };
const note = (what) => console.log(`check: note: ${what}`);
async function check(name, fn) {
  total++;
  const before = failures;
  try { await fn(); } catch (e) { fail(`${name}: the check itself failed (${e?.message ?? e})`, "fix the file it reads, or this check in scripts/check-copies.mjs"); }
  if (failures === before) passed++;
}
const same = (a, b) => readFileSync(at(a)).equals(readFileSync(at(b)));
const show = (v) => JSON.stringify(v);

// --- scripts/copies.txt ---
// `<file> <source> <copy>…`, `<file> <source> *` (every mod that has the file), `= <path> <path>`.
function copiesList() {
  const rules = [];
  read("scripts/copies.txt").split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) return;
    const w = line.split(/\s+/);
    if (w[0] === "=") {
      if (w.length !== 3) throw new Error(`scripts/copies.txt:${i + 1}: an = line takes two paths`);
      rules.push({ line: i + 1, paths: [w[1], w[2]] });
      return;
    }
    if (w.length < 3) throw new Error(`scripts/copies.txt:${i + 1}: a line takes a file, its source mod and its copies`);
    const [file, src, ...rest] = w;
    const copies = rest.includes("*") ? mods.filter((m) => m !== src && exists(`mods/${m}/${file}`)) : rest;
    rules.push({ line: i + 1, file, src, copies, all: rest.includes("*") });
  });
  return rules;
}
const rules = copiesList();

await check("1a byte copies", () => {
  for (const r of rules) {
    const pairs = r.paths ? [r.paths] : r.copies.map((m) => [`mods/${r.src}/${r.file}`, `mods/${m}/${r.file}`]);
    for (const [a, b] of pairs) {
      if (!exists(a)) { fail(`${a} is missing (scripts/copies.txt:${r.line})`, "restore it, or take its line out of scripts/copies.txt"); continue; }
      if (!exists(b)) { fail(`${b} is missing (scripts/copies.txt:${r.line})`, `cp ${a} ${b}, or take it off its line in scripts/copies.txt`); continue; }
      if (!same(a, b)) fail(`${b} differs from ${a}`, `make them the same: change the source (${a}), then cp it over every copy on scripts/copies.txt:${r.line}`);
    }
  }
});

await check("1b unlisted equal files", () => {
  if (!NOTES) return;
  const listed = new Set(rules.filter((r) => r.file).map((r) => r.file));
  const skip = /^(main\.js|mod\.json|preview.*\.svg|README\.md|VERSION)$/;
  const byName = new Map();
  for (const m of mods) for (const n of readdirSync(at(`mods/${m}`))) {
    if (skip.test(n) || listed.has(n) || !statSync(at(`mods/${m}/${n}`)).isFile()) continue;
    if (!byName.has(n)) byName.set(n, []);
    byName.get(n).push(m);
  }
  for (const [n, ms] of [...byName].sort()) {
    if (ms.length < 2) continue;
    const groups = [];
    for (const m of ms) {
      const g = groups.find((x) => same(`mods/${x[0]}/${n}`, `mods/${m}/${n}`));
      if (g) g.push(m); else groups.push([m]);
    }
    for (const g of groups) if (g.length > 1) note(`${n} is equal in ${g.join(", ")} but not in scripts/copies.txt (list it if it's a copy)`);
  }
});

await check("1c floating-file openers", () => {
  const line = (f) => rules.find((r) => r.file === f && !r.all);
  const ff = line("floatfile.js"), fa = line("floatfacts.js");
  if (!ff || !fa) { fail("scripts/copies.txt has no floatfile.js or floatfacts.js line", "put both back (see the floating-file comment there)"); return; }
  const on = (r, m) => r.src === m || r.copies.includes(m);
  for (const m of mods) {
    const opens = readdirSync(at(`mods/${m}`)).filter((n) => n.endsWith(".js") && n !== "floatfile.js")
      .some((n) => /from\s+["']\.\/floatfile\.js["']/.test(read(`mods/${m}/${n}`)));
    if (!opens) continue;
    for (const f of ["floatfile.js", "floatfacts.js"]) if (!exists(`mods/${m}/${f}`)) fail(`mods/${m} imports ./floatfile.js but has no ${f}`, `cp mods/ws-switcher/${f} mods/${m}/`);
    if (!on(ff, m)) fail(`mods/${m} opens floating files but isn't on scripts/copies.txt's floatfile.js line`, `add ${m} to it`);
    if (!on(fa, m)) fail(`mods/${m} opens floating files but isn't on scripts/copies.txt's floatfacts.js line`, `add ${m} to it`);
  }
});

await check("1d mirrored presets", () => {
  for (const p of ["decision", "spec"]) {
    const a = `mods/ws-specs/${p}.md`, b = `examples/presets/${p}.md`;
    if (!rules.some((r) => r.paths && r.paths[0] === a && r.paths[1] === b)) fail(`scripts/copies.txt has no "= ${a} ${b}" line`, "put it back: Specs starts its own copy of the preset");
  }
});

// --- 2: the same rule under another name, in pure files ---
const fnBody = (f) => String(f).replace(/^(async\s+)?function\s*[\w$]*\s*/, "");

await check("2a nextCardId = nextIdFrom", async () => {
  const { nextCardId } = await load("mods/ws-switcher/specfacts.js");
  const { nextIdFrom } = await load("mods/ws-board/idfacts.js");
  if (fnBody(nextCardId) !== fnBody(nextIdFrom)) fail("ws-switcher/specfacts.js nextCardId and ws-board/idfacts.js nextIdFrom have different lines", "copy idfacts.js nextIdFrom's body into nextCardId");
  const cases = [[["ACM-3.md", "acm-9.md", "x.md"], "ACM", ["ACM-10"]], [[], "T", []], [["a.b-2.md"], "a.b", ["A.B-3", " a.b-4 "]], [null, "X", null]];
  for (const c of cases) {
    const a = nextCardId(...c), b = nextIdFrom(...c);
    if (a !== b) fail(`nextCardId(${show(c)}) is ${show(a)}, nextIdFrom gives ${show(b)}`, "make them the same lines");
  }
  if (nextIdFrom(...cases[0]) !== "ACM-11") fail(`nextIdFrom(${show(cases[0])}) isn't "ACM-11"`, "the next id steps over parent: ids (idfacts.js)");
});

await check("2b boardField = boardplan field", async () => {
  const { boardField } = await load("mods/ws-switcher/specfacts.js");
  const { field, split } = await load("mods/ws-board/boardplan.js");
  const texts = [
    "---\nid: ACM-1\nparent: ACM-2\n---\nbody",
    "---\nparent: \"ACM-2\"\n---\n",
    "---\ntitle: 'it''s'\n---\n",
    "---\nparent: ACM-2 # the gift spec\n---\n",
    "---\r\nparent: ACM-7\r\nstatus: doing\r\n---\r\nbody",
    "no front matter\nparent: ACM-2\n",
    "---\nid: ACM-1\n---\n",
    "---\nparent: ACM-3\n---   \nbody",
    "---\nparent: \"bad\n---\n",
    "---\n---\n",
  ];
  for (const t of texts) for (const k of ["parent", "title", "status", "id"]) {
    const a = boardField(t, k), b = field(split(t).head, k);
    if (a !== b) fail(`boardField(${show(t)}, ${show(k)}) is ${show(a)}, the board reads ${show(b)}`, "make specfacts.js boardField the same lines as boardplan.js split, unquote and field");
  }
});

await check("2c boardColumns = boardOf", async () => {
  const { boardColumns } = await load("mods/ws-switcher/specfacts.js");
  const { boardOf } = await load("mods/ws-board/boardplan.js");
  const cfgs = [
    [{}, "acme"],
    [{ board: { columns: ["inbox", "doing", "check", "shipped"] } }, "acme"],
    [{ board: { start: "nowhere", finish: "also-not" } }, "acme"],
    [{ board: { columns: ["Todo", "DOING", "Review"], start: "Doing", finish: "REVIEW", prefix: "gx" } }, "globex"],
    [{ board: { columns: [] } }, "initech-2"],
    [{ board: { columns: ["only"] } }, "--"],
    [{ board: "not an object" }, null],
  ];
  for (const [cfg, id] of cfgs) {
    const a = boardColumns(cfg, id), b = boardOf({ ...cfg, id });
    for (const k of ["columns", "prefix", "start", "finish"]) {
      if (!isDeepStrictEqual(a[k], b[k])) fail(`boardColumns(${show(cfg)}, ${show(id)}).${k} is ${show(a[k])}, the board's is ${show(b[k])}`, "make specfacts.js boardFacts/boardColumns the same lines as boardplan.js boardOf");
    }
  }
});

await check("2d EDITOR_CATALOG", async () => {
  const s = (await load("mods/ws-settings/settingsfacts.js")).EDITOR_CATALOG;
  const f = (await load("mods/ws-files/filesfacts.js")).EDITOR_CATALOG;
  if (!isDeepStrictEqual(s, f)) fail("EDITOR_CATALOG differs between ws-settings/settingsfacts.js and ws-files/filesfacts.js", "make the two tables the same (Settings > Files offers Files' ids)");
});

await check("2e agent-title rules", async () => {
  const head = await load("mods/ws-pane/headfacts.js");
  const tabs = await load("mods/ws-tabs/tabfacts.js");
  const stat = await load("mods/ws-agents/statfacts.js");
  for (const t of ["", "  ", null, "agy", "Antigravity", "Google Antigravity CLI v1.2", "agy-cli 0.3.1", "fix bug", "agy: fix bug"]) {
    if (head.genericAgy(t) !== tabs.isGenericAgyTitle(t)) fail(`headfacts genericAgy(${show(t)}) and tabfacts isGenericAgyTitle disagree`, "make the two the same lines");
  }
  for (const x of [{ app: "agy" }, { agent: "antigravity" }, { program: { key: "antigravity" } }, { app: "claude" }, {}, null]) {
    if (head.isAgy(x) !== tabs.isAgyAgent(x)) fail(`headfacts isAgy(${show(x)}) and tabfacts isAgyAgent disagree`, "make the two the same lines");
  }
  if (fnBody(head.tokens) !== fnBody(stat.tokens)) fail("ws-pane/headfacts.js tokens and ws-agents/statfacts.js tokens have different lines", "copy statfacts.js tokens into headfacts.js");
  for (const n of [0, 999, 1000, 12345, 1e6, 2.5e6, null, -5]) {
    if (head.tokens(n) !== stat.tokens(n)) fail(`tokens(${n}) is ${show(head.tokens(n))} in headfacts, ${show(stat.tokens(n))} in statfacts`, "make the two the same lines");
  }
});

await check("2f presetsOf", async () => {
  const a = (await load("mods/ws-worktrees/handfacts.js")).presetsOf;
  const b = (await load("mods/ws-board/startfacts.js")).presetsOf;
  if (String(a) !== String(b)) fail("presetsOf differs between ws-worktrees/handfacts.js and ws-board/startfacts.js", "copy startfacts.js presetsOf into handfacts.js");
});

await check("2g checksOf = facts().checks", async () => {
  const { checksOf } = await load("mods/ws-switcher/mergefacts.js");
  const { facts } = await load("mods/ws-switcher/prfacts.js");
  const run = (name, status, conclusion, startedAt, workflowName) => ({ __typename: "CheckRun", name, status, conclusion, startedAt, workflowName });
  const said = (context, state) => ({ __typename: "StatusContext", context, state });
  const rollups = [
    null, [],
    [run("lint", "COMPLETED", "SUCCESS", "2026-01-01T00:00:00Z", "CI"), run("e2e `x` <b>", "COMPLETED", "FAILURE"), run("ios", "IN_PROGRESS", ""), run("docs", "COMPLETED", "SKIPPED"), run("a".repeat(90), "QUEUED", null)],
    [run("lint", "COMPLETED", "CANCELLED", "2026-01-01T00:00:00Z"), run("lint", "COMPLETED", "SUCCESS", "2026-01-01T00:01:00Z"), run("e2e", "COMPLETED", "TIMED_OUT", "2026-01-01T00:02:00Z"), run("e2e", "IN_PROGRESS", "", "2026-01-01T00:03:00Z")],
    [said("ci/deploy", "PENDING"), said("ci/want", "EXPECTED"), said("ci/err", "ERROR"), said("ci/ok", "SUCCESS"), run("gate", "COMPLETED", "ACTION_REQUIRED"), run("n", "COMPLETED", "NEUTRAL")],
  ];
  for (const r of rollups) {
    const a = checksOf(r), b = facts({ number: 1, statusCheckRollup: r }).checks;
    if (!isDeepStrictEqual(a, b)) fail(`mergefacts checksOf(${show(r)}) is ${show(a)}, prfacts facts() says ${show(b)}`, "make the two count checks by the same rule (the Merge dialog and the board's chip agree)");
  }
});

await check("2h quick replies' defaults", async () => {
  const { QUICK_DEFAULTS } = await load("mods/ws-notifications/notif.js");
  const { QUICK_SETTING } = await load("mods/ws-settings/settingsfacts.js");
  if (!isDeepStrictEqual(QUICK_DEFAULTS, QUICK_SETTING.default)) fail("QUICK_DEFAULTS in notif.js differs from QUICK_SETTING.default in settingsfacts.js", "make the two lists the same (a Reply's quick answers and Settings' list)");
});

// --- 3: copies inside main.js files, by their text ---
// The text of `const NAME = `…`` (a template literal) or `function NAME(…) {…}` in a file, or null.
function extract(path, name) {
  const t = read(path);
  const c = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?const ${name} = \``).exec(t);
  if (c) {
    let i = c.index + c[0].length;
    for (; i < t.length; i++) { if (t[i] === "\\") { i++; continue; } if (t[i] === "`") break; }
    return t.slice(c.index + c[0].length, i);
  }
  const f = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?function ${name}\\s*\\(`).exec(t);
  if (!f) return null;
  let i = t.indexOf("{", f.index), depth = 0, q = null;
  const start = i;
  for (; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === "\\") i++; else if (ch === q) q = null; continue; }
    if (ch === "/" && t[i + 1] === "/") { i = t.indexOf("\n", i); if (i < 0) break; continue; }
    if (ch === '"' || ch === "'" || ch === "`") { q = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return t.slice(start, i + 1);
  }
  return null;
}
function sameText(name, files, fix) {
  const got = files.map((p) => [p, extract(p, name)]);
  for (const [p, v] of got) if (v == null) fail(`${p} has no ${name}`, `restore it, or take ${p} out of check 3 in scripts/check-copies.mjs`);
  const have = got.filter(([, v]) => v != null);
  for (const [p, v] of have.slice(1)) if (v !== have[0][1]) fail(`${name} in ${p} differs from ${have[0][0]}'s`, fix);
}

await check("3a TRASH", () => {
  for (const g of [["ws-agents", "ws-history"], ["ws-files", "ws-changes"], ["ws-board", "ws-notes"], ["ws-automations", "ws-presets"]]) {
    sameText("TRASH", g.map((m) => `mods/${m}/main.js`), `make TRASH the same in ${g.join(" and ")} (the script that moves a file to the Trash)`);
  }
});

await check("3b dropEnterBreak", () => {
  for (const g of [["mods/ws-switcher/main.js", "mods/ws-board/main.js", "mods/ws-specs/dialogs.js"], ["mods/ws-agents/main.js", "mods/ws-presets/main.js"]]) {
    sameText("dropEnterBreak", g, `make dropEnterBreak the same in ${g.join(", ")}`);
  }
});

await check("3c cleanTitle", () => {
  const regexes = (p) => {
    const line = read(p).split("\n").find((l) => /(?:const|function) cleanTitle\b/.test(l)) ?? "";
    return [...line.matchAll(/\.replace\((\/(?:\\.|\[(?:\\.|[^\]])*\]|[^/\\[])+\/[a-z]*)/g)].map((m) => m[1]);
  };
  const a = regexes("mods/ws-tabs/main.js"), b = regexes("mods/ws-pane/headfacts.js");
  if (!a.length || !b.length) fail("cleanTitle not found in ws-tabs/main.js or ws-pane/headfacts.js", "restore it, or update check 3c");
  else if (!isDeepStrictEqual(a, b)) fail("cleanTitle's patterns differ between ws-tabs/main.js and ws-pane/headfacts.js", "make the two the same (a tab's and a pane header's title agree)");
});

// --- 4: look constants ---
const defs = (re) => modJs.flatMap((p) => read(p).split("\n").map((l, i) => [p, i + 1, l]).filter(([, , l]) => re.test(l)));

await check("4a MARK", () => {
  const found = defs(/^\s*(export\s+)?const MARK = \{/).map(([p, n, l]) => [p, n, l.trim().replace(/^export\s+/, "")]);
  if (!found.length) { fail("no `const MARK = {` in mods", "check 4a needs updating"); return; }
  for (const [p, n, l] of found) if (l !== found[0][2]) fail(`MARK at ${p}:${n} differs from ${found[0][0]}:${found[0][1]}`, "every MARK is the same table: copy it");
});

await check("4b PALETTE", () => {
  const found = defs(/^\s*(export\s+)?const (PALETTE|palette) = \[/).map(([p, n, l]) => [p, n, l.slice(l.indexOf("[")).trim()]);
  if (!found.length) { fail("no `const PALETTE = [` in mods", "check 4b needs updating"); return; }
  for (const [p, n, l] of found) if (l !== found[0][2]) fail(`PALETTE at ${p}:${n} differs from ${found[0][0]}:${found[0][1]}`, "every PALETTE lists the same colours in the same order: copy it");
});

await check("4c demo colours in the drawing", async () => {
  const { MARK } = await load("mods/ws-switcher/notif.js");
  const svg = read("mods/ws-switcher/preview.svg").toLowerCase();
  for (const [k, ws] of [["ansi4", "Acme"], ["ansi3", "Globex"], ["ansi2", "Initech"]]) {
    if (!svg.includes(String(MARK[k]).toLowerCase())) fail(`mods/ws-switcher/preview.svg doesn't use MARK.${k} (${MARK[k]}, ${ws})`, "draw the demo workspaces in the MARK colours");
  }
});

await check("4d sidebar footer height", async () => {
  const { ROWS, ROW, FOLDED, footerPx } = await load("mods/ws-chrome/footer.js");
  const px = footerPx(read("layouts/workspaces.json"));
  const want = ROWS.length * ROW + (FOLDED - ROW);
  if (px !== want) fail(`layouts/workspaces.json's sidebar-footer is ${px}px, ws-chrome/footer.js wants ${want} (${ROWS.length} rows × ${ROW} + ${FOLDED - ROW})`, "set its size.px to that (or change footer.js)");
  const main = read("mods/ws-chrome/main.js");
  const drawn = (main.match(/\.h\((?:28|ROW)\)/g) ?? []).length;
  if (ROW !== 28 && !/\.h\(ROW\)/.test(main)) fail(`footer.js ROW is ${ROW} but ws-chrome/main.js draws rows at h(28)`, "draw them at h(ROW)");
  if (drawn < 2) fail("ws-chrome/main.js doesn't draw the footer's rows at h(28) or h(ROW)", "draw them at footer.js ROW");
});

// --- 7: examples ---
function frontMatter(path) {
  const lines = read(path).split(/\r?\n/);
  if (lines[0] !== "---") return null;
  const end = lines.indexOf("---", 1);
  if (end < 0) return null;
  const keys = {};
  for (const l of lines.slice(1, end)) { const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(l); if (m) keys[m[1]] = m[2].trim(); }
  return keys;
}

await check("7 skills", () => {
  for (const n of readdirSync(at("examples/skills")).filter((n) => statSync(at(`examples/skills/${n}`)).isDirectory())) {
    const p = `examples/skills/${n}/SKILL.md`;
    if (!exists(p)) { fail(`${p} is missing`, "every skill folder holds a SKILL.md"); continue; }
    const fm = frontMatter(p);
    if (!fm) { fail(`${p} doesn't start with a --- front matter block`, "start it with ---, name, description, ---"); continue; }
    const keys = Object.keys(fm).sort().join(",");
    if (keys !== "description,name") fail(`${p}'s front matter has ${keys || "no keys"}`, "keep only name and description (every agent reads it)");
    if (fm.name !== undefined && fm.name.replace(/^["']|["']$/g, "") !== n) fail(`${p}'s name is ${show(fm.name)}, its folder ${n}`, "make name the folder's name");
    const nested = walk(`examples/skills/${n}`).filter((f) => basename(f) === "SKILL.md" && f !== p);
    for (const f of nested) fail(`${f} is a SKILL.md below a skill`, "rename it: an agent would take it for a second skill");
  }
});

await check("7 presets", () => {
  for (const n of readdirSync(at("examples/presets")).filter((n) => n.endsWith(".md"))) {
    const p = `examples/presets/${n}`;
    const fm = frontMatter(p);
    if (!fm) { fail(`${p} has no --- front matter`, "give it description and command"); continue; }
    if (!fm.description) fail(`${p} has no description`, "add one: the + menu and Presets show it");
    if (!fm.command) fail(`${p} has no command`, "add one starting with herdr-ws-agent");
    else if (!/^(env(\s+[A-Za-z_][\w]*=\S+)+\s+)?herdr-ws-agent(\s|$)/.test(fm.command)) fail(`${p}'s command doesn't start with herdr-ws-agent`, "start it through the launcher, so the guide and the preset's text reach the agent");
    if ("guide" in fm && fm.guide !== "off") fail(`${p} has guide: ${fm.guide}`, "leave guide out, or write guide: off");
  }
});

await check("7 no model ids in examples", () => {
  const re = /claude-(opus|sonnet|haiku|fable)-|gpt-[0-9]|gemini-[0-9]/;
  for (const p of walk("examples")) read(p).split("\n").forEach((l, i) => {
    if (re.test(l)) fail(`${p}:${i + 1} names a model id (${l.match(re)[0]}…)`, "use an alias (opus, sonnet) or leave the model to the person");
  });
});

// The ready-made automations: each one loads as the Automations screen reads it (a name it takes, a
// description, a `when:` that parses), and README and RECIPE count as many as the folder holds.
await check("7 automation starters", async () => {
  const { parseWhen } = await load("mods/ws-automations/when.js");
  // Read as main.js's init reads them: autofacts.js's front matter, the when: line as one line.
  const { splitFront, fieldValue } = await load("mods/ws-automations/autofacts.js");
  const one = (s) => String(s ?? "").replace(/\s*\n\s*/g, " ").trim();
  const dir = "mods/ws-automations/starters";
  const names = readdirSync(at(dir)).filter((n) => n.endsWith(".md") && !n.startsWith("."));
  for (const n of names) {
    const p = `${dir}/${n}`, { entries } = splitFront(read(p));
    const fm = entries.length ? { description: fieldValue(entries, "description"), when: one(fieldValue(entries, "when") ?? "") } : null;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(n.slice(0, -3))) fail(`${p}'s name isn't one the screen takes`, "use letters, digits, . _ and -");
    if (!fm) { fail(`${p} has no --- front matter`, "give it description and when"); continue; }
    if (!fm.description) fail(`${p} has no description`, "add one: its row's tooltip shows it");
    if (!fm.when) { fail(`${p} has no when: line`, "add one: without it the screen reads it as a link"); continue; }
    const w = parseWhen(fm.when);
    if (w.kind === "error") fail(`${p}'s when: ${show(fm.when)} doesn't parse (${w.message ?? w.error ?? "error"})`, "the screen skips it; write a when: line Automations reads");
    else if (w.kind === "board" && !["backlog", "todo", "doing", "review", "done"].includes(w.column)) fail(`${p} waits for the column ${show(w.column)}`, "use a column every board has: backlog, todo, doing, review or done");
  }
  const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const want = words[names.length] ?? String(names.length);
  const said = [["README.md", /\*\*(\w+) ready-made ones\*\*/i], ["RECIPE.md", /\*\*Ready-made ones\*\*: (\w+) come with/], ["RECIPE.md", /ends with "Ready-made" and (\w+) rows/]];
  for (const [p, re] of said) {
    const m = re.exec(read(p));
    if (!m) fail(`${p} no longer says how many ready-made automations there are (${re})`, "keep the count, or change this check");
    else if (m[1].toLowerCase() !== want) fail(`${p} says ${m[1]} ready-made automations, ${dir} has ${names.length}`, `write ${want}`);
  }
});

// --- 8a: pure files load under plain Node ---
await check("8a pure files load", async () => {
  const named = new Set(["slicetable.js", "boardplan.js", "knobs.js", "arrange.js", "openwith.js", "settingsbuild.js", "featuregate.js", "scratch.js", "beside.js", "follow.js", "gitscan.js", "repos.js", "notif.js", "cut.js", "drafter.js", "prdrafter.js", "notestate.js", "when.js", "check.js"]);
  const paths = new Set(["mods/ws-switcher/runner/poll.js", "mods/ws-chrome/footer.js", "mods/ws-vault/vaultview.js", "mods/ws-switcher/browser/snapshot.js", "mods/ws-tabs/views.js", "mods/ws-spaces/names.js"]);
  const files = modJs.filter((p) => /facts\.js$/.test(p) || named.has(basename(p)) || paths.has(p));
  for (const p of paths) if (!exists(p)) fail(`${p} is missing`, "restore it, or take it out of check 8a");
  for (const p of files) {
    if (/^\s*import\b[^;`]*?from\s+["'](herdr|gpui-kit|gpui-base)["']/m.test(read(p).replace(/`(?:\\.|[^`\\])*`/g, "``"))) { fail(`${p} imports herdr or gpui: it isn't pure`, "move what needs Herdr into main.js, so the rules stay testable"); continue; }
    try { await load(p); } catch (e) { fail(`${p} doesn't load under plain Node (${String(e?.message ?? e).split("\n")[0]})`, "fix it: pure files import only node: modules and pure siblings"); }
  }
});

// --- 12: shared keys listed at the top of ws-switcher/main.js ---
await check("12 shared keys listed", () => {
  const sw = read("mods/ws-switcher/main.js");
  const head = sw.slice(0, sw.search(/^import /m));
  const listed = new Set([...head.matchAll(/workspaces\.[A-Za-z0-9_.-]*[A-Za-z0-9_]/g)].map((m) => m[0]));
  const used = new Map();
  for (const p of modJs) {
    for (const m of read(p).matchAll(/\b(?:shared|setShared|updateShared)\(\s*(["'`])(workspaces\.[^"'`]*?)(?:\1|\$\{)/g)) {
      const k = m[2].replace(/[./:-]+$/, "");
      if (!used.has(k)) used.set(k, p);
    }
  }
  for (const [k, p] of [...used].sort()) if (!listed.has(k)) fail(`${k} (used in ${p}) isn't listed at the top of mods/ws-switcher/main.js`, "add a line for it there: its shape, who writes it, who reads it");
});

// --- 18: the layout ships the bottom terminal panel clean (drawerfacts.js shippedProblems()) ---
await check("18 layout panel shipped clean", async () => {
  const { shippedProblems } = await load("mods/ws-tabs/drawerfacts.js");
  for (const p of shippedProblems(JSON.parse(read("layouts/workspaces.json"))))
    fail(`layouts/workspaces.json: ${p}`, "sync with scripts/sync-from-home.sh (it resets the panel), or put the panel back as drawerfacts.js PLACEHOLDER says");
});

// --- 17: clock-skew-safe click/confirm guards (replaces prose rule; catches recurring negative-skew bug) ---
await check("17a clock-skew guard helpers", async () => {
  const pure = modJs.filter((p) => /facts\.js$/.test(p) || basename(p) === "notif.js");
  let tested = 0;
  for (const p of pure) {
    const src = read(p);
    if (!/\bexport\b[^\n]*\b(tooSoon|confirmGuardReady)\b/.test(src)) continue;
    const mod = await load(p);
    if (typeof mod.tooSoon === "function") {
      tested++;
      if (mod.tooSoon(1000, 1100) !== true || mod.tooSoon(1000, 1600) !== false)
        fail(`${p} tooSoon(at, now) window check failed`, "block within window (1000->1100 true), allow after (1000->1600 false)");
      if (mod.tooSoon(1000, 900) !== false)
        fail(`${p} tooSoon(1000, 900) returned true on negative clock skew`, "compare as d >= 0 && d < ms so a clock set back never freezes the UI");
    }
    if (typeof mod.confirmGuardReady === "function") {
      tested++;
      if (mod.confirmGuardReady(1000, 1100) !== false || mod.confirmGuardReady(1000, 1600) !== true)
        fail(`${p} confirmGuardReady(at, now) window check failed`, "block within window (1000->1100 false), allow after (1000->1600 true)");
      if (mod.confirmGuardReady(1000, 900) !== true)
        fail(`${p} confirmGuardReady(1000, 900) returned false on negative clock skew`, "allow when now < armedAt (d < 0 || d >= ms) so a clock set back never freezes the UI");
    }
  }
  if (tested < 4) fail(`check 17a only found ${tested} tooSoon helpers`, "verify pure guard helper discovery in scripts/check-copies.mjs");
});

await check("17b no new naive 300/500ms clock guards", () => {
  // Legacy sites awaiting cleanup; never increase these counts or add new files.
  const LEGACY = {
    "mods/ws-board/main.js": 2,
    "mods/ws-notes/main.js": 2,
    "mods/ws-notifications/main.js": 1,
    "mods/ws-pane/main.js": 1,
    "mods/ws-presets/main.js": 2,
    "mods/ws-switcher/main.js": 1,
    "mods/ws-tabs/main.js": 5,
    "mods/ws-worktrees/main.js": 1,
  };
  const naiveRe = /Date\.now\(\)\s*-\s*[^;]*?(?:<|>=)\s*(?:300|500)\b/;
  const skewSafeRe = />=\s*0\s*&&|<\s*0\s*\|\|/;
  const found = new Map();
  for (const p of modJs) {
    read(p).split("\n").forEach((line, i) => {
      if (naiveRe.test(line) && !skewSafeRe.test(line)) {
        if (!found.has(p)) found.set(p, []);
        found.get(p).push(i + 1);
      }
    });
  }
  for (const [p, lines] of [...found].sort()) {
    const cap = LEGACY[p] ?? 0;
    if (lines.length > cap) {
      fail(`${p}:${lines.join(",")} has ${lines.length} naive 300/500ms Date.now() guard(s) (ratchet cap ${cap})`,
        "use d >= 0 && d < ms (or tooSoon) so a clock set back never freezes the UI");
    }
  }
});

// --- 23: static JS checks (broken relative imports & duplicate class methods) ---
await check("23a relative static imports resolve", () => {
  const jsFiles = [...modJs, ...walk("scripts").filter((p) => /\.(?:m?js)$/.test(p))];
  const importRe = /^\s*(?:import|export)\s+(?:[^"'`;]*?\s+from\s+)?["'](\.\.?\/[^"']+)["']/gm;
  for (const p of jsFiles) {
    // Strip template literals and block comments so embedded code strings are not mistaken for imports.
    const clean = read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/`(?:\\.|[^`\\])*`/g, "``");
    for (const m of clean.matchAll(importRe)) {
      const target = join(dirname(p), m[1]);
      if (!exists(target)) fail(`${p} imports missing file ${m[1]}`, `fix the import path or restore ${target}`);
    }
  }
});

await check("23b no duplicate class methods", () => {
  const jsFiles = [...modJs, ...walk("scripts").filter((p) => /\.(?:m?js)$/.test(p))];
  for (const p of jsFiles) {
    let had = null;
    read(p).split("\n").forEach((l, i) => {
      if (/^(export (default )?)?class /.test(l)) had = l.endsWith("}") ? null : new Set();
      else if (l.startsWith("}")) had = null;
      const m = had && /^  (static )?(?:async )?(get |set )?\*?(#?[\w$]+)\(/.exec(l);
      if (!m) return;
      const [, stat = "", kind = "", name] = m;
      const key = stat + kind + name;
      if (had.has(key) || had.has(stat + name) || (!kind && (had.has(`${stat}get ${name}`) || had.has(`${stat}set ${name}`)))) {
        fail(`${p}:${i + 1} defines a second class method ${name}, silently replacing the first`, "rename or merge one of the two methods");
      }
      had.add(key);
    });
  }
});

console.log(`tally ${passed} ${total}`);
process.exit(failures ? 1 : 0);
