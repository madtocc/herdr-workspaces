// The Maps tab's rules (Specs > Maps, spec herdr/maps S2): the list's groups and rows, a map's head line,
// its components with their decisions and specs, the gear's Archify engine row, the words for what the CLI
// answered, and what Make a map and Update map tell their agent. What the tab shows comes from
// herdr-ws-spec map list|engine status|engine install|open --json (S1); these functions only decide words,
// order and where an agent works. Only viewfacts.js (pure, too) is imported, so `node` can test it.

import { groupItems, firstOf, when } from "./viewfacts.js";

// The list's groups, in the order they're drawn: Can't be read first, as Decisions and Specs have it,
// then the workspace's own maps (its overview), then each repo's.
export const MAP_GROUPS = [
  { key: "unreadable", title: "Can't be read" },
  { key: "workspace", title: "Workspace" },
  { key: "repo", title: "Repos" },
];

const arr = (v) => (Array.isArray(v) ? v : []);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fileName = (f) => String(f ?? "").split(/[\\/]/).pop();
// "system.architecture.json" and "architecture.json" name their map "system" and "architecture".
export const mapStem = (f) => { const n = fileName(f); return n === "architecture.json" ? "architecture" : n.replace(/\.architecture\.json$/, "").replace(/\.json$/, ""); };

// A row's key: the map's id, or its file for one that can't be read.
export const mapKey = (m) => (m?.group === "unreadable" || !m?.id ? `file:${m?.file}` : m.id);

// The rows from map list's JSON: the unreadable files as rows of their own, then the maps. A map that belongs to a
// repo (in its docs/maps, or in the workspace's folder naming that repo's origin) is a Repos row; the rest, the
// workspace's overview, a Workspace row. The repos' rows are kept together, by repo, in the CLI's order otherwise.
export function mapsOf(list) {
  const bad = arr(list?.unreadable).map((u) => ({ id: u.id ?? null, title: mapStem(u.file), file: u.file, home: u.home ?? null, why: u.why ?? null, group: "unreadable" }));
  const maps = arr(list?.maps).map((m) => ({ ...m, title: m.title || mapStem(m.file), group: m.repo ? "repo" : "workspace" }));
  const order = [...new Set(maps.filter((m) => m.repo).map((m) => m.repo))];
  const ws = maps.filter((m) => !m.repo);
  const repos = order.flatMap((r) => maps.filter((m) => m.repo === r));
  return [...bad, ...ws, ...repos];
}

// The freshness as a row or head says it: "2 commits ahead", "Up to date", "Pinned commit not in git history",
// "updated 7 Dec" (an overview, by its file's date).
export function freshWords(f, now = Date.now()) {
  if (!f) return "";
  if (f.state === "current") return "Up to date";
  if (f.state === "unpinned") return f.modified ? `updated ${when(f.modified, now)}` : "not pinned to a commit";
  return String(f.text ?? "");
}
// Whether the freshness wants a look (amber): the code moved on, or the pinned commit is gone.
export const staleFresh = (f) => f?.state === "behind" || f?.state === "missing";

// A list row: { line, meta, tone }. line: where it lives (the repo, or "workspace"); meta: its freshness, its
// components and decisions; tone: err when a decision it shows was reviewed Goes against, work when it's behind.
export function mapRow(m, now = Date.now()) {
  if (m.group === "unreadable") return { line: m.home ?? "", meta: `Can't be read: ${m.why ?? "it isn't an Archify map"}`, tone: "err" };
  const n = arr(m.components).length, d = Number(m.decisionCount ?? arr(m.decisions).length) || 0;
  // The red dot says Goes against at a glance; the words come last, after what every row has.
  const parts = [freshWords(m.freshness, now), plural(n, "component"), plural(d, "decision"), m.against ? "goes against one" : ""];
  return { line: m.repo ?? m.home ?? "", meta: parts.filter(Boolean).join(" · "), tone: m.against ? "err" : staleFresh(m.freshness) ? "work" : "ok" };
}

export const mapGroupsOf = (maps, o = {}) => groupItems(maps, MAP_GROUPS, {
  groupOf: (m) => m.group, key: mapKey, text: (m) => { const r = mapRow(m); return `${m.title ?? ""} ${m.id ?? ""} ${r.line} ${r.meta}`; }, ...o,
});
// The row picked when none was by hand: the one picked before, if it's still there, else the first map that can be
// read (a file that can't be read is listed first, but a map is what the tab is for), else the first row.
export const firstMap = (maps, before = null) => firstOf(maps, MAP_GROUPS.filter((g) => g.key !== "unreadable"), (m) => m.group, mapKey, before)
  ?? firstOf(maps, MAP_GROUPS, (m) => m.group, mapKey, null);

// The map's head line, { mono, rest }: "api/system" then "in api's docs/maps · 2 commits ahead" (its counts are the
// Components section's).
export function mapSub(m, { name = "the workspace", now = Date.now() } = {}) {
  if (m.group === "unreadable") return { mono: m.id ?? fileName(m.file), rest: "Can't be read" };
  const where = m.home === "workspace" ? `in ${name}'s own folder${m.repo ? `, for ${m.repo}` : ""}` : `in ${m.home}'s docs/maps`;
  return { mono: m.id, rest: [where, freshWords(m.freshness, now)].filter(Boolean).join(" · ") };
}

// A decision's status and its latest review, as a component's line says them.
const STATUS = { accepted: "In force", proposed: "Proposed", deferred: "Deferred", shaping: "Being shaped" };
export function decisionLine(d) {
  const words = [`${STATUS[d.status] ?? d.status}${d.branch ? ` on ${d.branch}` : ""}`, d.verdict === "against" ? "Goes against" : d.verdict === "follows" ? "Follows" : ""].filter(Boolean);
  return { id: d.id, title: d.title ?? "", words: words.join(" · "), tone: d.verdict === "against" ? "err" : d.status === "accepted" ? "ok" : "work" };
}
const CHANGE = { added: "adds it", modified: "changes it", removed: "removes it" };
const SPEC_STATUS = { accepted: "accepted", proposed: "waiting for you", shaping: "being shaped" };
// A spec whose change diagram marks the component: "acme/gift changes it · accepted".
export function specLine(s) {
  return { id: s.id, words: [CHANGE[s.change] ?? "names it", SPEC_STATUS[s.status] ?? s.status, s.branch ? `on ${s.branch}` : ""].filter(Boolean).join(" · ") };
}

// A map's components as the detail draws them: { id, label, sub, sources, unmatched, decisions, specs, against }.
// sub: the sublabel and the type ("Node · backend"); unmatched: an overview's source paths that name no repo.
export function componentRows(m) {
  return arr(m?.components).map((c) => ({
    id: c.id,
    label: c.label || c.id,
    sub: [c.sublabel, c.type].filter(Boolean).join(" · "),
    sources: arr(c.sources),
    unmatched: arr(c.unmatched).length ? `${listOf(arr(c.unmatched))} ${c.unmatched.length === 1 ? "names" : "name"} no repo of this workspace, so no decision is matched there` : "",
    decisions: arr(c.decisions).map(decisionLine),
    specs: arr(c.specs).map(specLine),
    against: Boolean(c.against),
  }));
}
const listOf = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// The Components section's right words: "2 of 3 covered by decisions" (a Goes against shows on its component).
export function componentsRight(m) {
  const cs = arr(m?.components);
  const covered = cs.filter((c) => arr(c.decisions).length).length;
  return cs.length ? `${covered} of ${cs.length} covered by decisions` : "none";
}

// The overview's links down to other maps: [{ component, label, target }] (target: the map's id, or null when its
// href names no map Herdr found).
export function drillRows(m) {
  return arr(m?.drilldowns).map((d) => ({ component: d.component ?? "", label: d.label || d.href || "", target: d.target ?? null, href: d.href ?? "" }));
}

// --- the engine ---

// What the CLI said about Archify (map engine status), as the tab and the gear say it. busy: an install this view
// started is running. { state: "missing" | "installing" | "installed" | "broken", line, path, uninstall, install }.
// broken: HERDR_ARCHIFY_DIR is set and isn't an Archify folder (it wins over every other copy, so it's said).
export function engineState(st, { busy = false } = {}) {
  if (!st) return { state: "unknown", line: "Reading…", path: null, install: false, uninstall: false };
  const installing = busy || Boolean(st.installing);
  if (st.installed) {
    return { state: installing ? "installing" : "installed", line: [`Installed`, st.version ? `v${st.version}` : "", st.sourceWords ?? ""].filter(Boolean).join(" · "),
      path: st.path ?? null, install: false, uninstall: Boolean(st.managed) && !installing, source: st.source ?? null };
  }
  if (installing) return { state: "installing", line: "Installing…", path: st.managedPath ?? null, install: false, uninstall: false };
  if (st.note) return { state: "broken", line: `Not usable: ${st.note}`, path: null, install: false, uninstall: false, source: st.source ?? "env" };
  return { state: "missing", line: "Not installed", path: null, install: true, uninstall: false };
}
// The gear's row's second line: what the source means here.
export function engineNote(es) {
  if (es.state === "installed" && es.source === "managed") return "Herdr downloaded it from tt-a1i/archify's releases; Uninstall removes only this copy.";
  if (es.state === "installed" && es.source === "skill") return "Your own Archify skill: Herdr uses it and never changes or removes it.";
  if (es.state === "installed" && es.source === "env") return "HERDR_ARCHIFY_DIR names it: Herdr uses it first while it's set.";
  if (es.state === "broken") return "Unset HERDR_ARCHIFY_DIR, or point it at an Archify folder, and Maps uses the others again.";
  if (es.state === "installing") return "Downloading Archify from GitHub (about 6 MB) and checking its digest.";
  if (es.state === "missing") return "Maps renders each map with Archify (tt-a1i/archify, Apache-2.0). Install downloads it from GitHub into ~/.herdr/maps; nothing goes into ~/.agents/skills.";
  return "";
}

// The words for a failed engine install or uninstall, from the CLI's answer.
export function engineError(r, fallback = "herdr-ws-spec gave no answer") {
  const m = String(r?.json?.message ?? r?.error ?? fallback).replace(/^herdr-ws-spec:\s*/, "");
  return m.charAt(0).toUpperCase() + m.slice(1);
}
// What Open in browser or Open plain's answer means: { ok, missing, text, warnings }. missing: Archify isn't there
// (the tab offers Install Archify, never the raw error, F5).
export function openAnswer(r) {
  const j = r?.json;
  if (j?.ok === true) return { ok: true, missing: false, text: "", warnings: arr(j.warnings) };
  if (j?.error === "engine_missing") return { ok: false, missing: true, text: String(j.message ?? ""), warnings: [] };
  // The strip's title already says Archify couldn't render it: its words start after the CLI's "… (<file>): ".
  const text = String(j?.message ?? r?.error ?? "herdr-ws-spec gave no answer").replace(/^Archify couldn't render \S+ \([^)]*\):\s*/, "");
  return { ok: false, missing: false, text: text.charAt(0).toUpperCase() + text.slice(1), warnings: [] };
}

// --- Make a map and Update map: where the agent works and what it's told ---

const q = (s) => `"${String(s).replace(/["\\$`]/g, "\\$&")}"`;
const list = (xs) => xs.map((x) => `- ${x}`).join("\n");
// A branch slug from a map's stem: lowercase letters, digits and hyphens.
const slug = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "map";
// The branch an agent writes a repo's map on (keep "in"): maps/architecture to make one, maps/<stem>-update to update
// one. A taken name gets -2, -3 … where the worktree is made (launch.js makeTree).
export const mapBranch = (kind, stem = "") => (kind === "update" ? `maps/${slug(stem)}-update` : "maps/architecture");
// The tab's name for the agent.
export const mapTabName = (kind, stem = "") => (kind === "update" ? `Update ${slug(stem)} map` : "Make a map").slice(0, 40);

// Where Make a map's agent writes: in the repos (keep "in": one worktree per repo it can read, and the workspace's
// overview in its maps folder) or out of them (every map in the workspace's maps folder).
export function makeMapPlan(status) {
  const repos = arr(status?.repos).filter((r) => r && r.name && r.ok !== false && r.path);
  return { out: status?.keep === "out" || !repos.length, repos };
}
// Where Update map's agent works: a map in a repo's docs/maps on its own branch in a worktree (main's checkout
// untouched), one in the workspace's folder in place. { kind: "repo", repo } | { kind: "folder" }.
export function updateMapPlan(m, status) {
  if (m?.home && m.home !== "workspace") {
    const repo = arr(status?.repos).find((r) => r && r.name === m.home && r.ok !== false && r.path) ?? null;
    return repo ? { kind: "repo", repo } : { kind: "none", why: `${m.home} isn't one of the repos Specs can read now.` };
  }
  return { kind: "folder" };
}

// What every map agent is told about Archify and the map's form.
function archifyLines({ archify, workspace }) {
  return [
    `Archify is at ${archify}: read ${archify}/SKILL.md and its schemas/architecture.schema.json for the architecture JSON (components with id, type, label, sublabel; connections; layout). Run it with \`node ${archify}/bin/archify.mjs\`; don't install it anywhere else and don't run npm or npx.`,
    `A Herdr map is one Archify architecture JSON: \`schema_version: 1\`, \`diagram_type: "architecture"\`, \`meta.title\`, \`meta.output\` (<stem>.html), \`meta.feedback_links: false\`. Give each component \`sources: [{ "path": "<folder or file>" }]\` naming the code it is, so Herdr can match the decisions that cover those paths; leave \`sources\` off a component with no code of its own (a database, an outside service). Keep ids short and stable (\`api\`, \`worker\`): specs name components by id.`,
    `Don't write HTML: Herdr renders the map itself with the decisions stamped on (\`herdr-ws-spec map open <id> --workspace ${workspace}\`).`,
  ];
}
// path: where the repo's code is read (a worktree, or its folder); at: when its commit is read.
const repoMapRules = (archify, path, at = "before you start") => `A repo's map pins the commit it describes: \`meta.repository\` is \`{ "url": "<git remote get-url origin>", "revision": "<git rev-parse HEAD>" }\` read in ${path} ${at}, and its sources are paths inside the repo. Check it with \`node ${archify}/bin/archify.mjs validate architecture <file> --json --repo-root ${path}\` until it passes.`;

// Make a map (state: Archify installed, no map yet). trees: [{ repo, path, branch, base }] (keep "in"), mapsDir: the
// workspace's maps folder (the overview there; every map, keep "out").
// existing: the maps already there ([{ id, file }]; + New on a tab that has some), left as they are.
export function makeMapTask({ workspace, wsName, archify, mapsDir, trees = [], out = false, repos = [], existing = [] }) {
  const names = repos.map((r) => r.name ?? r);
  const where = out
    ? `Where: ${wsName}'s maps folder, ${mapsDir}, out of the repos and not in git (no branch, no commit). Write one map per repo as <repo>.architecture.json there, its \`meta.repository.url\` that repo's origin so Herdr counts it as that repo's map${names.length > 1 ? `, and an overview, overview.architecture.json, whose components are the repos (sources \`<repo>/<path>\`) with \`drilldowns: [{ "href": "<repo>.html", "label": "…" }]\` down to each repo's map` : ""}.`
    : `Where: each repo's docs/maps folder, on a branch made for this in a worktree of its own (main's checkout doesn't change; the person brings the map in with a pull request):\n${list(trees.map((t) => `${t.repo}: ${t.path}, on the new branch ${t.branch} from ${t.base}. Write docs/maps/architecture.json there and commit it on that branch; don't push.`))}${names.length > 1 ? `\nThen an overview of the whole workspace in ${wsName}'s maps folder, ${mapsDir}/overview.architecture.json (not in git): the repos as components, sources \`<repo>/<path>\`, and \`drilldowns: [{ "href": "<repo>--architecture.html", "label": "…" }]\` down to each repo's map.` : ""}`;
  // The workspace folder's maps are "<id>-workspace/…" when a repo has the workspace's name (mapfacts' workspaceMapHome).
  const home = names.some((n) => String(n).toLowerCase() === String(workspace).toLowerCase()) ? `${workspace}-workspace` : workspace;
  const overview = names.length > 1 ? `Check the overview with \`herdr-ws-spec map render ${home}/overview --workspace ${workspace}\` until it prints the page's path (Herdr leaves the overview's sources out for Archify, which can't check paths across repos).` : "";
  return [
    `Make the architecture map of ${wsName} for Herdr's Maps: the parts of the system${names.length ? ` (${names.join(", ")})` : ""}, how they talk to each other, and which code each part is.`,
    `Read first: ${wsName}'s AGENTS.md and rules, the decisions (\`herdr-ws-spec list --workspace ${workspace}\`), and the code. Map what is there now, at the level a new teammate needs: services, apps, workers, stores and outside services, usually 5 to 15 components per map. Look facts up in the code; don't invent parts.`,
    existing.length ? `Maps already there, left as they are (Update map refreshes one): ${existing.map((m) => `${m.id} (${m.file})`).join(", ")}. Add only what's missing.` : "",
    ...archifyLines({ archify, workspace }),
    repoMapRules(archify, out ? "<the repo's folder>" : "<its worktree>"),
    where,
    overview,
    `When every map passes, stop and say what you mapped. The person looks at it in Specs > Maps${out ? "" : " once the branches are merged"}.`,
  ].filter(Boolean).join("\n\n");
}

// Update map. map: the list's map ({ id, title, file, home, repo }); where: { kind: "repo", repo, path, branch, base,
// file, mainFile } (a worktree made for it; mainFile: the map in main's checkout, which the list read) or { kind: "folder", file, repoPath } (the workspace's folder: the map's repo's
// main checkout, to read, when it names one).
export function updateMapTask({ workspace, wsName, archify, map, where }) {
  const repo = where.kind === "repo";
  return [
    `Update the map ${map.id} (${map.title ?? mapStem(map.file)}) of ${wsName} so it matches the code as it is now.`,
    repo
      ? `Where: the repo ${where.repo}. You are in a worktree of it made for this, ${where.path}, on the new branch ${where.branch} from ${where.base}; the map is ${where.file} there${where.mainFile ? ` (if it isn't, it was never committed: copy it from ${where.mainFile} first)` : ""}. Commit the updated map on that branch and don't push: main's checkout doesn't change, and the person brings it in with a pull request.`
      : `Where: ${map.file}, in ${wsName}'s own folder, out of the repos and not in git: edit it in place, no branch and no commit.${where.repoPath ? ` It maps ${map.repo}: read that repo's code in ${where.repoPath}.` : ""}`,
    `Read the map, then the code its components' sources name and what changed since its pinned commit (\`git log --stat <meta.repository.revision>..HEAD\` where it pins one). Add, rename or drop components and connections to match; keep the ids of the components that are still there, since specs and the decisions overlay name them. Don't touch what is still right.`,
    ...archifyLines({ archify, workspace }),
    map.repo ? repoMapRules(archify, repo ? where.path : where.repoPath ?? `<${map.repo}'s folder>`, "for the commit you read the code at") : "",
    map.repo ? "" : `Check it with \`herdr-ws-spec map render ${map.id} --workspace ${workspace}\` until it prints the page's path.`,
    `Then stop and say what changed. The person looks at it in Specs > Maps.`,
  ].filter(Boolean).join("\n\n");
}

// --- A spec's Visual changes (S3): its Archify diagrams beside spec.md (spec list's `diagrams`) ---

// "2 added · 1 modified · 1 removed", or what a diagram without change marks is.
export function changeWords(counts) {
  const n = counts ?? {};
  const bits = ["added", "modified", "removed"].filter((k) => n[k] > 0).map((k) => `${n[k]} ${k}`);
  return bits.length ? bits.join(" · ") : "No change marks";
}
// The section's rows: each diagram (title; its type and changes; its file's name in mono; the branch it's on when it
// isn't merged yet), then each file named like a diagram that isn't one (Can't be read, with why).
export function diagramRows(spec) {
  const rows = arr(spec?.diagrams).map((d) => ({
    key: `${d.branch ?? ""}:${d.name}`, name: d.name, title: d.title || d.name, type: d.diagram_type, file: d.file,
    line: [d.diagram_type, changeWords(d.counts)].join(" · "), branch: d.branch ?? null, html: d.html ?? null, current: d.current === true,
  }));
  const bad = arr(spec?.diagramProblems).map((x) => ({ key: `bad:${x.branch ?? ""}:${x.name}`, name: x.name, title: x.name, file: x.file, problem: true,
    line: `Can't be read: ${x.why ?? "not an Archify diagram"}`, branch: x.branch ?? null }));
  return [...rows, ...bad];
}
// Who may start an agent on a spec's diagrams: one waiting for the person, or accepted and not done. Being shaped, its
// own agent draws them (the spec skill); declined or done, nothing is left to draw.
export const VISUAL_GROUPS = ["waiting", "branch", "building"];
// What the section shows. es: engineState(…). { kind: "list" | "none" | "missing" | "installing" | "unknown",
// rows, right, draw (Visualize changes / Refresh visual diff may start an agent), text }.
export function visualState(spec, es) {
  const rows = diagramRows(spec);
  const draw = VISUAL_GROUPS.includes(spec?.group);
  const n = rows.filter((r) => !r.problem).length;
  const right = n ? plural(n, "diagram") : "";
  if (rows.length) return { kind: "list", rows, right, draw, text: "" };
  const state = es?.state ?? "unknown";
  if (state === "installed") return { kind: "none", rows, right, draw,
    text: draw ? "No diagrams yet. An agent can draw what this spec changes, marked added, modified and removed, beside its spec.md." : "No diagrams beside its spec.md." };
  if (state === "installing") return { kind: "installing", rows, right, draw: false, text: "Archify is being installed. Diagrams can be drawn once it's in." };
  if (state === "unknown") return { kind: "unknown", rows, right, draw: false, text: "" };
  return { kind: "missing", rows, right, draw: false, text: "Diagrams of what a spec changes need Archify. Install it in Maps." };
}

// The branch a merged repo spec's diagrams are drawn on (its main checkout untouched), and the agent's tab.
export const visualBranch = (s) => `spec/${slug(s)}-visual`;
export const visualTabName = (kind, s) => `${kind === "refresh" ? "Refresh" : "Visualize"} ${slug(s)}`.slice(0, 40);

// Visualize changes / Refresh visual diff. spec: the list's spec ({ id, title, file, diagrams }); where: specPlace's
// ({ kind: "out", file } | { kind: "repo", repo, path, branch, base, fresh, file }); maps: [{ id, file }] the baseline
// maps (map list's); refresh: bring the diagrams there up to date instead of drawing new ones.
export function visualTask({ workspace, wsName, archify, spec, where, maps = [], refresh = false }) {
  const ds = arr(spec?.diagrams);
  const dir = where.kind === "repo" ? `${where.path}/${String(where.file).replace(/\/spec\.md$/, "")}` : String(where.file ?? spec.file).replace(/\/spec\.md$/, "");
  const place = where.kind === "repo"
    ? `Where: the repo ${where.repo}, in a worktree ${where.fresh ? "made for this" : "of that branch"}, ${where.path}, on ${where.fresh ? `the new branch ${where.branch} from ${where.base}` : `its branch ${where.branch}`}. Write the diagrams in ${dir}, beside the spec's spec.md, and commit them on that branch; don't push.${where.fresh ? " Main's checkout doesn't change: the person brings them in with a pull request, and Specs lists them from this branch until then." : ""}`
    : `Where: ${dir}, beside the spec's spec.md, in ${wsName}'s own folder, out of the repos and not in git: no branch, no commit.`;
  return [
    refresh
      ? `Bring the diagrams of the spec ${spec.id} ("${spec.title ?? spec.id}") up to date with the spec as it is now and with the workspace's maps: ${ds.map((d) => d.name).join(", ")}.`
      : `Draw what the spec ${spec.id} ("${spec.title ?? spec.id}") changes in ${wsName}, as Archify diagrams beside its spec.md, so the person sees it before and while it's built.`,
    `Read the spec first: \`herdr-ws-spec spec show ${spec.id} --workspace ${workspace}\`. Don't change spec.md itself${spec.status === "accepted" ? " (it's accepted: a change shows as changed since it was accepted)" : ""}; the diagrams are files of their own.`,
    maps.length
      ? `The workspace's maps (baseline): ${maps.map((m) => `${m.id} (${m.file})`).join(", ")}. Reuse their component ids for the parts that are already there, so Specs > Maps lists this spec under each component it marks.`
      : `${wsName} has no map yet: name components with short, stable ids (\`api\`, \`worker\`), as a map of it would.`,
    `Archify is at ${archify}: read ${archify}/SKILL.md, ${archify}/references/pr-review.md (its "Merged superset with one hop of context" is how a change diagram is drawn) and the schema of the type you draw in ${archify}/schemas/. Run it with \`node ${archify}/bin/archify.mjs\`; don't install it anywhere else and don't run npm or npx.`,
    `Each diagram is one JSON file named <name>.<type>.json (changes.architecture.json, checkout.sequence.json): \`schema_version: 1\`, its \`diagram_type\`, \`meta.title\` saying what it shows, \`meta.output\` <name>.html, \`meta.feedback_links: false\`. Draw before and after in one diagram: mark each element the spec adds, changes or removes with \`change: "added" | "modified" | "removed"\` (removed ones stay where they were), keep the unchanged neighbours that make it readable, one hop, and nothing more. An architecture diagram for the parts; a sequence, workflow, dataflow, lifecycle or erd one only where the spec changes a flow, a state machine or a schema. One to three diagrams; none for a change of words or looks only.`,
    refresh ? `Keep each file's name and the ids still right; add, change or drop marks to match the spec. Draw a new diagram only where the spec now changes something none of them shows.` : "",
    `Check each with \`herdr-ws-spec map render --spec ${spec.id} <file name> --workspace ${workspace}\` until it prints the page's path: Herdr renders it in its own folder. Don't write HTML beside the spec.`,
    place,
    `Then stop and say which diagrams you wrote. The person opens them from the spec in Specs (Visual changes).`,
  ].filter(Boolean).join("\n\n");
}
