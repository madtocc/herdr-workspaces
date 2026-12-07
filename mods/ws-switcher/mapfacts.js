// Specs: Maps. The rules herdr-ws-spec's `map` commands read Archify architecture maps by, with no
// imports, so `node` can test them. Nothing here touches the disk, the network or git: the CLI
// (bin/herdr-ws-spec) and maps/engine.js hand it file text, git's answers and the decisions.
//
// A map is an Archify architecture diagram (github.com/tt-a1i/archify, Apache-2.0), authored as
// `architecture.json` or `<name>.architecture.json` in the workspace's maps folder or a repo's
// docs/maps. Herdr never changes the file: what it shows over it (the decisions that cover each
// component, a Goes against) is stamped into a copy that Archify renders under maps/.rendered/.

// ---------------------------------------------------------------------------------------------
// The engine: Archify, installed by Herdr or the person's own

export const ARCHIFY_REPO = "tt-a1i/archify";
export const ARCHIFY_ASSET = "archify.zip";
// What makes a folder an Archify install (the install checks the unpacked zip for both).
export const ENGINE_FILES = ["bin/archify.mjs", "SKILL.md"];
export const ENGINE_MISSING = "Archify isn't installed: run herdr-ws-spec map engine install (or Install Archify in Specs > Maps).";

// Where Archify is looked for, in order: HERDR_ARCHIFY_DIR, the copy Herdr installed
// (~/.herdr/maps/archify), then the person's own skill (~/.agents/skills/archify, ~/.claude/skills/archify).
// [{ dir, source: "env" | "managed" | "skill" }]
export function engineCandidates({ env = {}, home }) {
  const out = [];
  const e = String(env.HERDR_ARCHIFY_DIR ?? "").trim();
  if (e) out.push({ dir: e === "~" ? home : e.startsWith("~/") ? home + e.slice(1) : e, source: "env" });
  out.push({ dir: `${home}/.herdr/maps/archify`, source: "managed" });
  out.push({ dir: `${home}/.agents/skills/archify`, source: "skill" });
  out.push({ dir: `${home}/.claude/skills/archify`, source: "skill" });
  return out;
}

// The engine to use: the first candidate that is an install (has(dir) says so). A HERDR_ARCHIFY_DIR
// that isn't one wins anyway, with its error, as HERDR_BROWSER_BIN does: the person set it on purpose.
export function pickEngine(candidates, has) {
  for (const c of candidates) {
    if (has(c.dir)) return { ...c, ok: true };
    if (c.source === "env") return { ...c, ok: false, error: `HERDR_ARCHIFY_DIR is ${c.dir}, which isn't an Archify folder (no bin/archify.mjs)` };
  }
  return null;
}

// skill-release.json's version ("3.3.5"), or null.
export function releaseVersion(text) {
  try { const j = JSON.parse(String(text ?? "")); return typeof j?.version === "string" && j.version.trim() ? j.version.trim() : null; } catch { return null; }
}

// How Specs' gear names where the engine came from.
export const SOURCE_WORDS = { env: "HERDR_ARCHIFY_DIR", managed: "Managed by Herdr", skill: "Installed skill" };

// A zip entry's path inside the install, or null for one that must not be written: absolute, with
// a drive, a backslash, a .. or . part, or empty. prefix: the zip's one top folder ("archify/"), cut.
export function zipEntryPath(name, prefix = "") {
  let n = String(name ?? "");
  if (prefix) { if (!n.startsWith(prefix)) return null; n = n.slice(prefix.length); }
  if (!n || n.includes("\\") || n.includes("\0") || n.startsWith("/") || /^[A-Za-z]:/.test(n)) return null;
  const parts = n.replace(/\/$/, "").split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  return n;
}
// The one folder every entry sits in ("archify/"), or "" when they don't share one.
export function zipPrefix(names) {
  const first = String(names[0] ?? "").split("/")[0];
  if (!first || names.some((n) => !String(n).startsWith(first + "/"))) return "";
  return first + "/";
}

// ---------------------------------------------------------------------------------------------
// Map files and ids

export const isMapFile = (name) => /^(?:architecture|[^/\\]+\.architecture)\.json$/.test(String(name)) && !String(name).startsWith(".");
// "system.architecture.json" → "system"; "architecture.json" → "architecture".
export const mapStem = (name) => String(name).replace(/\.json$/, "").replace(/\.architecture$/, "");
export const mapId = (home, name) => `${home}/${mapStem(name)}`;
// The prefix of the workspace folder's map ids: the workspace's id, or "<id>-workspace" when one of its
// repos has that name (a one-repo workspace named after its repo), so the two maps' ids never meet.
export const workspaceMapHome = (wsId, repoNames = []) =>
  repoNames.some((n) => String(n).toLowerCase() === String(wsId).toLowerCase()) ? `${wsId}-workspace` : String(wsId);
// The rendered file's name in maps/.rendered/: herdr-workspaces/system → herdr-workspaces--system(.plain).html
export const renderName = (id, plain = false) => `${String(id).replace(/[^A-Za-z0-9._-]+/g, "--")}${plain ? ".plain" : ""}`;

// The map's JSON, or why it can't be read: not JSON, or not an Archify architecture map (the fields
// Archify requires before anything else: schema_version 1, diagram_type, meta.title, components
// each with an id, a type and a label). meta.output isn't required: the rendered copy sets it.
export function readMap(text) {
  let j;
  try { j = JSON.parse(String(text ?? "")); } catch (e) { return { error: `isn't JSON (${String(e.message ?? e).replace(/^JSON\.parse: /, "")})` }; }
  const why = mapProblem(j);
  return why ? { error: why } : { map: j };
}
export function mapProblem(j) {
  if (!j || typeof j !== "object" || Array.isArray(j)) return "isn't a JSON object";
  if (j.schema_version !== 1) return `its schema_version is ${JSON.stringify(j.schema_version ?? null)}, not 1`;
  if (j.diagram_type !== "architecture") return `its diagram_type is ${JSON.stringify(j.diagram_type ?? null)}, not "architecture"`;
  if (!j.meta || typeof j.meta !== "object" || Array.isArray(j.meta)) return "it has no meta";
  if (typeof j.meta.title !== "string" || !j.meta.title.trim()) return "its meta has no title";
  if (!Array.isArray(j.components) || !j.components.length) return "it has no components";
  const ids = new Set();
  for (const [i, c] of j.components.entries()) {
    if (!c || typeof c !== "object") return `component ${i + 1} isn't an object`;
    if (typeof c.id !== "string" || !c.id) return `component ${i + 1} has no id`;
    if (typeof c.label !== "string" || !c.label) return `component ${c.id} has no label`;
    if (typeof c.type !== "string" || !c.type) return `component ${c.id} has no type`;
    if (ids.has(c.id)) return `two components have the id ${c.id}`;
    ids.add(c.id);
  }
  return null;
}

// A component's source paths as written: [{ path }]'s paths, or [] (no sources, or not a list).
export function sourcePaths(c) {
  if (!Array.isArray(c?.sources)) return [];
  return c.sources.map((s) => (typeof s === "string" ? s : s?.path)).filter((p) => typeof p === "string" && p.trim()).map((p) => p.trim());
}

// The map's revision when it's pinned to a commit (meta.repository.revision), else null.
export function pinnedRevision(map) {
  const r = map?.meta?.repository?.revision;
  return typeof r === "string" && /^[0-9a-fA-F]{7,40}$/.test(r.trim()) ? r.trim() : null;
}

// Two repository addresses name the same repo: https, ssh and scp forms, .git and case of the host aside.
export function repoKey(url) {
  let s = String(url ?? "").trim();
  if (!s) return null;
  const scp = /^[^@/]+@([^:/]+):(.+)$/.exec(s);
  if (scp) s = `${scp[1]}/${scp[2]}`;
  else s = s.replace(/^[a-z+]+:\/\//i, "").replace(/^[^@/]+@/, "");
  s = s.replace(/\/+$/, "").replace(/\.git$/i, "");
  const [host, ...rest] = s.split("/");
  return rest.length ? `${host.toLowerCase().replace(/:\d+$/, "")}/${rest.join("/")}` : null;
}
export const sameRepo = (a, b) => Boolean(repoKey(a)) && repoKey(a) === repoKey(b);

// Where a source path points: { repo, rel } (rel "" for the whole repo), or null. On a map of one
// repo it's a path in that repo; on a workspace overview it starts with the repo's name
// (herdr-workspaces/mods/ws-specs).
export function sourceTarget(p, { repo = null, repos = [] } = {}) {
  const s = String(p ?? "").replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/\/+$/, "");
  if (repo) return s && !s.startsWith("/") && !s.split("/").includes("..") ? { repo, rel: s } : null;
  const [first, ...rest] = s.split("/");
  if (!first || !repos.includes(first) || rest.includes("..")) return null;
  return { repo: first, rel: rest.join("/") };
}

// The paths to try covers globs on for one source: the path itself and, for a folder, every
// tracked file under it (files: the repo's tracked files; rel "" is the whole repo).
export function sourceCandidates(rel, files = []) {
  if (!rel) return [...files];
  const out = [rel];
  const pre = rel + "/";
  for (const f of files) if (f.startsWith(pre)) out.push(f);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Freshness

// What a map's freshness line says. f: { revision, missing (the pinned commit isn't in the repo),
// ahead (git rev-list --count <revision>..HEAD), modified (the file's date, YYYY-MM-DD) }.
export function freshness(f) {
  if (f.revision && f.missing) return { state: "missing", revision: f.revision, text: "Pinned commit not in git history" };
  if (f.revision && Number.isInteger(f.ahead)) {
    return { state: f.ahead === 0 ? "current" : "behind", revision: f.revision, ahead: f.ahead, text: f.ahead === 0 ? "up to date" : `${f.ahead} commit${f.ahead === 1 ? "" : "s"} ahead` };
  }
  return { state: "unpinned", modified: f.modified ?? null, text: f.modified ? `updated ${f.modified}` : "not pinned to a commit" };
}

// ---------------------------------------------------------------------------------------------
// Decisions over components

// The decisions a map shows: in force, deferred or proposed, readable, with covers.
export const MAP_STATUSES = ["accepted", "deferred", "proposed"];
export const mapDecision = (d) => Boolean(d) && !d.error && MAP_STATUSES.includes(d.status) && Array.isArray(d.covers) && d.covers.length > 0;

// Each decision's newest review verdict ("follows" | "against"): reviews.jsonl's last line for it.
export function latestVerdicts(reviews) {
  const out = {};
  for (const r of reviews ?? []) if (r?.id && (r.verdict === "follows" || r.verdict === "against")) out[r.id] = r.verdict;
  return out;
}

// The decisions covering one component. targets: [{ repo, rel, candidates }] (sourceTarget plus
// sourceCandidates); covers(d, repo, rel): specfacts' glob rule. Sorted by id.
export function componentDecisions(targets, decisions, covers, verdicts = {}) {
  const hit = [];
  // A decision only on a branch (a repo's proposal on its worktree) counts, with its branch; one id
  // both in main and on a branch is listed once, as main has it.
  const merged = (d) => d.merged !== false;
  for (const d of [...decisions].sort((a, b) => Number(merged(b)) - Number(merged(a)))) {
    if (!mapDecision(d) || hit.some((h) => h.id === d.id)) continue;
    if (targets.some((t) => t.candidates.some((p) => covers(d, t.repo, p)))) {
      hit.push({ id: d.id, title: d.title, status: d.status, verdict: verdicts[d.id] ?? null, file: d.file ?? null, branch: merged(d) ? null : d.branch ?? null });
    }
  }
  return hit.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}

const STATUS_WORD = { accepted: "in force", deferred: "deferred", proposed: "proposed" };
// "herdr/ADR-0001 follows" / "herdr/ADR-0004 goes against" / "herdr/ADR-0006 (proposed)".
export function decisionWord(d) {
  const v = d.verdict === "against" ? " goes against" : d.verdict === "follows" ? " follows" : "";
  const st = d.status !== "accepted" ? `${STATUS_WORD[d.status] ?? d.status}${d.branch ? ` on ${d.branch}` : ""}` : d.branch ? `on ${d.branch}` : "";
  return `${d.id}${v}${st ? ` (${st})` : ""}`;
}

// ---------------------------------------------------------------------------------------------
// The overlay: the copy Archify renders

const EXPLANATION_MAX = 1200; // Archify's schema
// The component's tag with the decisions stamped after what the author wrote:
// "2 ADRs" and "Goes against herdr/ADR-0004" for each one whose newest review goes against.
export function stampedTag(tag, decisions) {
  if (!decisions.length) return tag ?? null;
  const bits = [`${decisions.length} ADR${decisions.length === 1 ? "" : "s"}`];
  for (const d of decisions) if (d.verdict === "against") bits.push(`Goes against ${d.id}`);
  return [typeof tag === "string" && tag.trim() ? tag.trim() : null, ...bits].filter(Boolean).join(" · ");
}
// The explanation with the decisions listed after the author's, within Archify's 1200 characters:
// "Decisions: herdr/ADR-0001 Files float… (in force, follows); …", titles cut first, then "and N more".
export function stampedExplanation(text, decisions) {
  const own = typeof text === "string" && text.trim() ? text.trim() : "";
  if (!decisions.length) return own || null;
  const item = (d, titleMax) => {
    const t = titleMax != null && d.title.length > titleMax ? d.title.slice(0, Math.max(1, titleMax - 1)).trimEnd() + "…" : d.title;
    const v = d.verdict === "against" ? "goes against" : d.verdict === "follows" ? "follows" : "not reviewed";
    return `${d.id} ${t} (${STATUS_WORD[d.status] ?? d.status}, ${v})`;
  };
  const join = (list, more) => `${own ? own + "\n\n" : ""}Decisions: ${list.join("; ")}${more ? `; and ${more} more` : ""}.`;
  for (const max of [null, 80, 40, 16]) {
    const s = join(decisions.map((d) => item(d, max)));
    if (s.length <= EXPLANATION_MAX) return s;
  }
  for (let n = decisions.length - 1; n >= 0; n--) {
    const s = join(decisions.slice(0, n).map((d) => item(d, 16)), decisions.length - n);
    if (s.length <= EXPLANATION_MAX) return s;
  }
  return own.slice(0, EXPLANATION_MAX);
}

// The file part of an href ("api.html?x#focus=a" → "api.html") and what follows it.
const splitHref = (h) => { const m = /^([^?#]*)(.*)$/.exec(String(h ?? "")); return { file: m[1], rest: m[2] }; };

// The html names an href may use for a map: its meta.output's file name, <stem>.html and its rendered name.
export function mapHtmlNames(m) {
  const out = new Set();
  const o = m.map?.meta?.output;
  if (typeof o === "string" && o) out.add(o.split("/").pop());
  out.add(`${mapStem(m.name)}.html`);
  out.add(`${renderName(m.id)}.html`);
  return out;
}
// The map an href opens, among maps ([{ id, name, home, map }]): one in the same home first.
export function hrefTarget(href, maps, from = null) {
  const { file } = splitHref(href);
  if (!file) return null;
  const hits = maps.filter((m) => mapHtmlNames(m).has(file));
  return (from && hits.find((m) => m.home === from.home)) ?? hits[0] ?? null;
}
// Each component's drilldowns with the map each opens: [{ component, href, label, diagram_type, target }].
export function drilldownsOf(m, maps) {
  const out = [];
  for (const c of m.map.components) {
    for (const d of Array.isArray(c.drilldowns) ? c.drilldowns : []) {
      const t = hrefTarget(d?.href, maps, m);
      out.push({ component: c.id, href: d?.href ?? null, label: d?.label ?? null, diagram_type: d?.diagram_type ?? null, target: t ? t.id : null });
    }
  }
  return out;
}

// The copy of a map Archify renders. m: { id, map }. facts: { [componentId]: { decisions } }.
// opts: { plain (no decisions stamped), maps (for drilldown hrefs), strip (drop sources and
// meta.repository: Archify can't check them), output (the html's name) }.
// The source map isn't touched: this works on a deep copy.
export function overlayMap(m, facts = {}, { plain = false, maps = [], strip = false, output = null } = {}) {
  const j = JSON.parse(JSON.stringify(m.map));
  j.meta.feedback_links = false;
  if (output) j.meta.output = output;
  const link = (href) => {
    const t = hrefTarget(href, maps, m);
    return t ? `${renderName(t.id, plain)}.html${splitHref(href).rest}` : href;
  };
  if (typeof j.meta.parentHref === "string") j.meta.parentHref = link(j.meta.parentHref);
  if (strip) delete j.meta.repository;
  for (const c of j.components) {
    if (Array.isArray(c.drilldowns)) c.drilldowns = c.drilldowns.map((d) => (d && typeof d.href === "string" ? { ...d, href: link(d.href) } : d));
    if (typeof c.href === "string" && !/^[a-z]+:/i.test(c.href)) c.href = link(c.href);
    if (strip) delete c.sources;
    if (plain) continue;
    const ds = facts[c.id]?.decisions ?? [];
    if (!ds.length) continue;
    const tag = stampedTag(c.tag, ds);
    if (tag) c.tag = tag;
    const ex = stampedExplanation(c.explanation, ds);
    if (ex) c.explanation = ex;
    if (ds.some((d) => d.verdict === "against")) c.emphasis = true;
  }
  // Sources anywhere else (connections, boundaries) go with the repository too.
  if (strip) for (const k of Object.keys(j)) if (Array.isArray(j[k])) for (const x of j[k]) if (x && typeof x === "object" && "sources" in x) delete x.sources;
  return j;
}

// Archify said why it didn't render: its error, then its diagnostics' messages, once each.
export function archifyError(receipt, stderr = "") {
  const seen = new Set();
  const lines = [];
  const add = (s) => { const t = String(s ?? "").trim(); if (t && !seen.has(t)) { seen.add(t); lines.push(t); } };
  if (receipt && typeof receipt === "object") {
    add(receipt.error);
    // receipt.error usually lists every diagnostic already (with its detail): each is said once.
    const said = String(receipt.error ?? "");
    for (const d of Array.isArray(receipt.diagnostics) ? receipt.diagnostics : []) {
      if (d?.severity !== "warning" && !said.includes(String(d?.message ?? "").trim())) add(d?.message);
    }
  }
  if (!lines.length) add(String(stderr ?? "").split("\n").filter((l) => l.trim()).slice(-3).join(" "));
  return lines.join(" ") || "Archify failed without saying why";
}
// A failure only the source evidence caused (sources and meta.repository): rendering without them works.
export const evidenceOnly = (receipt) => Array.isArray(receipt?.diagnostics) && receipt.diagnostics.length > 0 &&
  receipt.diagnostics.filter((d) => d?.severity !== "warning").every((d) => String(d?.code ?? "").startsWith("repository-evidence/"));

// ---------------------------------------------------------------------------------------------
// Specs' change-marked diagrams (Slice 3 grows the discovery; the matching is here)

export const DIAGRAM_TYPES = ["architecture", "workflow", "sequence", "dataflow", "lifecycle", "erd", "tree", "class", "timeline", "waterfall", "explainer"];
export const isDiagram = (j) => Boolean(j) && typeof j === "object" && j.schema_version === 1 && DIAGRAM_TYPES.includes(j.diagram_type);
const CHANGES = ["added", "modified", "removed"];
// The ids a diagram marks: { added: [], modified: [], removed: [] }, from every top-level list of
// elements (components, connections, participants…) whose items carry an id and a change mark, and
// the members inside them (an ERD entity's or a class's attributes and methods, named by name) as
// <element>.<member>; a line with no id (connection, edge, flow, message) as <from>-><to>.
export function diagramChanges(j) {
  const out = { added: [], modified: [], removed: [] };
  if (!isDiagram(j)) return out;
  const mark = (id, change) => { if (CHANGES.includes(change) && !out[change].includes(id)) out[change].push(id); };
  for (const v of Object.values(j)) {
    if (!Array.isArray(v)) continue;
    for (const x of v) {
      if (!x || typeof x !== "object") continue;
      // A line without an id of its own (a connection, edge, flow or message) by its ends: from->to.
      if (typeof x.id !== "string") { if (typeof x.from === "string" && typeof x.to === "string") mark(`${x.from}->${x.to}`, x.change); continue; }
      mark(x.id, x.change);
      for (const inner of Object.values(x)) {
        if (!Array.isArray(inner)) continue;
        for (const y of inner) if (y && typeof y === "object" && typeof (y.id ?? y.name) === "string") mark(`${x.id}.${y.id ?? y.name}`, y.change);
      }
    }
  }
  return out;
}

// A spec's diagram file beside spec.md: its name without .json and, when it repeats it, its type
// (changes.architecture.json → changes, flow.sequence.json → flow).
export function diagramStem(name, type = null) {
  const s = String(name).replace(/\.json$/i, "");
  return type && s.endsWith(`.${type}`) && s.length > type.length + 1 ? s.slice(0, -(type.length + 1)) : s;
}
// The branch Visualize changes draws a merged repo spec's diagrams on: spec/<slug>-visual (-2, -3 … when taken).
export const isVisualBranch = (branch, slug) => new RegExp(`^spec/${String(slug).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-visual(?:-\\d+)?$`).test(String(branch ?? ""));
// What spec list|show say of one diagram. j: the parsed file (isDiagram).
export function diagramFacts(name, j) {
  const changes = diagramChanges(j);
  return {
    name, stem: diagramStem(name, j.diagram_type), diagram_type: j.diagram_type,
    title: typeof j.meta?.title === "string" && j.meta.title.trim() ? j.meta.title.trim() : diagramStem(name, j.diagram_type),
    changes, counts: { added: changes.added.length, modified: changes.modified.length, removed: changes.removed.length },
  };
}
// The rendered page's name for a spec's diagram (spec--acme--gift--changes); two diagrams of one
// spec with one stem (flow.sequence.json, flow.workflow.json) keep their whole names.
export function specRenderName(specId, d, all = []) {
  const twin = all.some((o) => o !== d && o.name !== d.name && o.stem === d.stem);
  return renderName(`spec/${specId}/${twin ? diagramStem(d.name) : d.stem}`);
}
// The diagram `map open --spec <id> [diagram]` means: by file name or stem (any case), the only
// one when none is named. { d } or { error, names }.
export function pickDiagram(diagrams, want) {
  const ds = diagrams ?? [];
  if (!ds.length) return { error: "none", names: [] };
  const names = ds.map((d) => d.name);
  if (want == null || want === "") return ds.length === 1 ? { d: ds[0] } : { error: "which", names };
  const k = String(want).toLowerCase();
  const hit = ds.filter((d) => d.name.toLowerCase() === k || d.stem.toLowerCase() === k || diagramStem(d.name).toLowerCase() === k);
  return hit.length === 1 ? { d: hit[0] } : { error: hit.length ? "which" : "unknown", names };
}
// The copy of a spec's diagram Archify renders: no feedback footer, our page's name, and without
// its source evidence when there's no checkout to check it against (strip).
export function diagramCopy(j, { output = null, strip = false } = {}) {
  const c = JSON.parse(JSON.stringify(j));
  c.meta = c.meta && typeof c.meta === "object" ? c.meta : {};
  c.meta.feedback_links = false;
  if (output) c.meta.output = output;
  if (strip) {
    delete c.meta.repository;
    for (const k of Object.keys(c)) if (Array.isArray(c[k])) for (const x of c[k]) if (x && typeof x === "object" && "sources" in x) delete x.sources;
  }
  return c;
}
// One line per diagram for spec show: "changes.architecture.json  architecture  Gift flow  2 added · 1 modified".
export function diagramLine(d) {
  const n = d.counts, bits = [];
  for (const k of CHANGES) if (n[k]) bits.push(`${n[k]} ${k}`);
  return `${d.name}  ${d.diagram_type}  ${d.title}  ${bits.join(" · ") || "no change marks"}${d.html ? "" : "  (not rendered yet)"}`;
}
// The specs whose diagrams mark a component: diagrams [{ spec, status, file, changes }], only
// specs accepted, proposed or being shaped. [{ id, status, change, file }], one per spec.
export const TOUCHING_STATUSES = ["accepted", "proposed", "shaping"];
export function specsTouching(diagrams, componentId) {
  const out = [];
  for (const d of diagrams ?? []) {
    if (!TOUCHING_STATUSES.includes(d.status) || out.some((o) => o.id === d.spec)) continue;
    const change = CHANGES.find((k) => (d.changes?.[k] ?? []).includes(componentId));
    if (change) out.push({ id: d.spec, status: d.status, change, file: d.file ?? null, ...(d.branch ? { branch: d.branch } : {}) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// What the CLI prints

const pad = (s, n) => (String(s).length >= n ? String(s) + "  " : String(s).padEnd(n));
export function listLine(m, widths = { id: 26, title: 29, home: 18 }) {
  const n = m.decisionCount;
  return `${pad(m.id, widths.id)}${pad(m.title, widths.title)}${pad(m.home, widths.home)}${m.components.length} component${m.components.length === 1 ? "" : "s"} · ${n} decision${n === 1 ? "" : "s"} · ${m.freshness.text}${m.against ? " · goes against a decision" : ""}`;
}
export function componentLine(c, widths = { id: 11, label: 16 }) {
  const n = c.decisions.length;
  const ds = n ? `${n} decision${n === 1 ? "" : "s"} (${c.decisions.map(decisionWord).join(", ")})` : "0 decisions";
  const sp = c.specs?.length ? ` · spec${c.specs.length === 1 ? "" : "s"}: ${c.specs.map((s) => s.id).join(", ")}` : "";
  return `  ${pad(c.id, widths.id)}${pad(c.label, widths.label)}${ds}${sp}`;
}
