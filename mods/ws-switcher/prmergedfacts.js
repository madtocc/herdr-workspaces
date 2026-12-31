// prmergedfacts.js: what a merged pull request does to a board card: which of its rows it closes, and whether the card goes to the last column. By this go the
// window's watch and the background runner (prs.js), and the phone's part for a merge asked for there with no window (phone/prmerge.js). No
// Herdr imports: texts are given, and so are gh and git (each: args to { code, stdout }, or null).

import { split, field, withFields } from "./cardfields.js";
import { BRANCH_FIELDS, branchPr } from "./prfacts.js";
import { rowsMergedSync, sliceRows, withPrCells } from "./slicetable.js";
// The spec a card names (its spec: line): where its file is and its slice ids, read as herdr-ws-spec reads them.
import { parseJsonc, readBlock, masterOn, parseSpec, SAFE_ID, SPEC_FILE, REPO_SPECS } from "./specfacts.js";

const low = (s) => String(s ?? "").trim().toLowerCase();
const baseOf = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// A card's text after the merge: { text, moved: [slice ids], held: [{ slice, held, why }], closes (it's in the last column by this), was (it was already) }.
//   unit: { repo, branch, pr (the link), home }: slicetable.js rowOfPr's, for a spec card. merged: prfacts.js branchPr's. facts: { onBranch, local },
//   what onBranchOf and afterEach found. board: boardOf's. hold: what holds the card (holdAt).
// A plain card goes to the last column. A spec card's rows of that pull request (its PR cell, or its head branch in its repo) close by
// herdr-ws-spec spec sync's rule, wherever they are (Review, Doing, Backlog), unless held back, and the card moves only once every row is
// closed: with Specs on, every slice of its spec needs one. A card in the last column stays; its finished rows get the link.
export function cardAfterMerge(text, { unit, merged, facts = {}, board, hold }) {
  const done = board.columns[board.columns.length - 1], rows = Boolean(sliceRows(text)?.length);
  if (low(field(split(text).head, "status")) === done) return { text: rows ? linked(text, unit, board) : text, moved: [], held: [], closes: false, was: true };
  if (!rows) return { text: withFields(text, { status: done }), moved: [], held: [], closes: true };
  const m = rowsMergedSync(text, unit, merged, facts, board, hold?.ids ?? null, hold?.mode === "rows"), closes = m.rows && m.allDone;
  return { text: closes ? withFields(m.text, { status: done }) : m.text, moved: m.moved, held: m.held, closes };
}
// The merged link in the blank PR cells of its rows in the finish column or later.
export const linked = (text, unit, board) => withPrCells(text, unit, unit.pr, board).text;

// What the card's Done rule holds it to: { mode, ids }, or { file }: its spec's, and holdOf() of that text says it. "rows": nothing to
// hold it to beyond its rows (Specs is off for the workspace, by its own block or the master switch, or the card has a Slices table but no spec:
// line): the card finishes when every row is in the last column, the rule the watch had before spec sync, and no spec sync is offered (it
// refuses while Specs is off, and a card with no spec has none to sync). "spec": Specs is on and the spec named by the card's spec: line
// ("<home>/<slug>") was read, from its file in the workspace's specs folder when the home is the workspace, else docs/specs in the workspace
// folder of that name (its main checkout), by herdr-ws-spec's own rules (specfacts.js readBlock, parseSpec): ids are its slice ids, and every
// one needs a row in the last column. "unread": Specs is on and the spec can't be read (or workspace.jsonc can't), so the card stays where it
// is. "badhome": the spec: line names a home that is neither the workspace nor one of its folders (or isn't an id at all); the card stays and no
// spec sync is offered.
//   spec: the line. def: the workspace. wsPath: its folder. cfg, settings: the texts of workspace.jsonc and ~/.herdr/settings.jsonc, or null.
export function holdAt({ spec, def, wsPath, home, cfg, settings }) {
  const unread = { mode: "unread", ids: null }, rows = { mode: "rows", ids: null }, badhome = { mode: "badhome", ids: null }, id = String(spec ?? "").trim();
  if (!def) return unread;
  if (!id) return rows;
  if (cfg === null) return unread;
  let block;
  try { block = readBlock(parseJsonc(cfg), { id: def.id, wsDir: wsPath, root: def.root, home }); } catch { return unread; }
  if (!block.on || !masterOn(settings)) return rows;
  const at = id.indexOf("/"), homeId = at > 0 ? id.slice(0, at) : "", slug = at > 0 ? id.slice(at + 1) : "";
  // A home this workspace doesn't have: spec sync can't find it either, so the toast says so instead of offering it.
  if (!homeId || !SAFE_ID.test(slug) || !SAFE_ID.test(homeId)) return badhome;
  let dir = null;
  if (low(homeId) === low(def.id)) dir = block.specsDir;
  else {
    const folders = def.folders?.length ? def.folders : (def.children ?? []).map((c) => `${def.root}/${c}`);
    // A workspace that lists no folders is its root's repo to herdr-ws-spec (reposOf), so the root counts here too.
    const repo = folders.find((x) => low(baseOf(x)) === low(homeId)) ?? (!def.folders?.length && def.root && low(baseOf(def.root)) === low(homeId) ? def.root : null);
    if (!repo) return badhome;
    dir = `${repo}/${REPO_SPECS}`;
  }
  return dir ? { file: `${dir}/${slug}/${SPEC_FILE}` } : unread;
}
export function holdOf(text) {
  const sp = text === null ? null : parseSpec(text);
  return !sp || sp.error || !sp.slices.length ? { mode: "unread", ids: null } : { mode: "spec", ids: sp.slices.map((x) => x.id) };
}

// Where a followed pull request's repo may be on this computer, best first: the first that's there counts, else the last. t: { repo (a row's: a workspace
// folder's name), worktree, folder }. path(folder): a card's folder as a full path; expand(path). null: no folder of that name.
export function foldersOf(t, def, { path, expand }) {
  if (!t.repo) return [t.worktree ? expand(t.worktree) : null, def ? path(t.folder) : null].filter(Boolean);
  const folders = def.folders?.length ? def.folders : (def.children ?? []).map((c) => `${def.root}/${c}`);
  // A blank Repo cell is the card's folder:, else the root (slicetable.js rowRepo), wherever that is.
  const it = folders.find((f) => low(baseOf(f)) === low(t.repo)) ?? (low(baseOf(path(t.folder))) === low(t.repo) ? path(t.folder) : null);
  return it ? [it] : null;
}

// Every pull request on its branch, the merged one with them (undefined when gh couldn't say: rows found by the branch are held back then).
// repo: as gh's --repo has it.
export async function onBranchOf({ repo, branch, merged }, gh) {
  if (!repo || !branch || branch.startsWith("-")) return undefined;
  const r = await gh(["pr", "list", "--repo", repo, "--head", branch, "--state", "all", "--limit", "50", "--json", BRANCH_FIELDS]);
  let list;
  try { list = r?.code === 0 ? JSON.parse(r.stdout).map(branchPr) : undefined; } catch {}
  if (list && !list.some((p) => p.number === merged.number)) list.push(merged);
  return list;
}
// In one clone, the commits after each merged head of that branch: { [head]: { gone, missing, after } }, locally and as origin/<branch> (herdr-ws-spec's
// commitsAfter, the same steps: change both). git(args) runs in it.
export async function afterEach({ branch, merged, onBranch }, git) {
  const ok = async (args) => { const r = await git(args); return r?.code === 0 ? String(r.stdout ?? "").trim() : null; }, out = {}, refs = [];
  if (!branch || branch.startsWith("-")) return out;
  for (const ref of [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]) if ((await ok(["rev-parse", "--verify", "-q", `${ref}^{commit}`])) !== null) refs.push(ref);
  for (const { head } of (onBranch ?? [merged]).filter((x) => x.state === "merged" && x.head)) {
    if (!refs.length) out[head] = { gone: true, missing: false, after: 0 };
    else if ((await ok(["cat-file", "-e", `${head}^{commit}`])) === null) out[head] = { gone: false, missing: true, after: 0 };
    else {
      let after = 0;
      for (const ref of refs) after = Math.max(after, Number(await ok(["rev-list", "--count", `${head}..${ref}`])) || 0);
      out[head] = { gone: false, missing: false, after };
    }
  }
  return out;
}
