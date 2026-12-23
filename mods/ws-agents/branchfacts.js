// Which Agents rows say their branch, without imports so `node --test` can check it. main.js reads
// each agent's folder (its pane's live folder in panes(), else its terminal's cwd) and that folder's
// git (its common dir, so a worktree and its main checkout are one repo, its own git dir and its branch) and hands
// them in; nothing here calls Herdr.

// What `git symbolic-ref -q --short HEAD` said, in a row's words: the branch; "detached" when HEAD
// isn't on one (it ends with 1 and prints nothing); null when the folder is no repo or is gone.
export function headWord(code, stdout) {
  if (code === 0) return String(stdout ?? "").replace(/\r?\n$/, "") || null;
  return code === 1 ? "detached" : null;
}

// What `git rev-parse --path-format=absolute --git-common-dir --git-dir` said (needs git 2.31: an older
// git echoes the flag back, which makes three lines, and reads as no repo): { repo, dir }. `repo` is the
// repo's own git folder, one for the main checkout and all of its worktrees; `dir` is this folder's own
// (the same for the main checkout, `<repo>/worktrees/<name>` for a linked worktree). null: no repo.
export function gitFolders(code, stdout) {
  if (code !== 0) return null;
  const lines = String(stdout ?? "").split(/\r?\n/).filter(Boolean);
  return lines.length === 2 ? { repo: lines[0], dir: lines[1] } : null;
}

// The branch each row shows: address -> branch, only for agents whose repo has another agent on
// a different branch. `list`: [{ address, repo, branch }], every agent of the shown workspace (any
// space, helpers too); repo or branch null (no repo, another machine, not read yet) counts for
// nothing. Every agent on one branch, or alone on its repo: nothing shows.
export function shownBranches(list) {
  const byRepo = new Map();
  const seen = new Set();
  for (const a of list ?? []) {
    if (!a?.address || !a.repo || !a.branch || seen.has(a.address)) continue;
    seen.add(a.address);
    if (!byRepo.has(a.repo)) byRepo.set(a.repo, []);
    byRepo.get(a.repo).push(a);
  }
  const out = new Map();
  for (const members of byRepo.values()) {
    if (new Set(members.map((m) => m.branch)).size < 2) continue;
    for (const m of members) out.set(m.address, m.branch);
  }
  return out;
}

// The git folders worth watching (a `git switch` there can change what rows show): the repos with two
// of the workspace's agents or more, from the same list as shownBranches() (`{ address, repo, dir }`).
// An agent alone on its repo shows nothing whatever its branch, so its repo isn't watched; once a second
// agent comes, the watch starts and reads the repo's folders again. `perWorktree` (Linux): Herdr's watcher
// there skips every subfolder of a git folder but refs and info, so a linked worktree's own git folder
// (`dir`, where its HEAD is) is watched too: one more slot for each, only for those repos.
export function watchedFolders(list, perWorktree = false) {
  const byRepo = new Map();
  const seen = new Set();
  for (const a of list ?? []) {
    if (!a?.address || !a.repo || seen.has(a.address)) continue;
    seen.add(a.address);
    if (!byRepo.has(a.repo)) byRepo.set(a.repo, []);
    byRepo.get(a.repo).push(a);
  }
  const out = new Set();
  for (const [repo, members] of byRepo) {
    if (members.length < 2) continue;
    out.add(repo);
    if (perWorktree) for (const m of members) if (m.dir && m.dir !== repo) out.add(m.dir);
  }
  return out;
}

// Whether what a watch of `root` (a repo's git folder, or on Linux a worktree's own) reported can move a
// row's branch, so its folders are read again. Only a HEAD does: `<root>/HEAD`, or a worktree's in a
// repo's (`worktrees/<name>/HEAD`), or a worktree's folder going away (`worktrees`, `worktrees/<name>`),
// or the root itself (Herdr's "refresh everything"). The index (every `git status`), commits, fetches,
// packs and objects don't. `repo`: the repo's git folder when `root` is a worktree's own: on Linux Herdr
// watches it too (and its `refs` and `info`) for such a root and reports its paths, which are judged by
// the same rule from the repo. A path under neither as written (a symlinked or differently spelled
// path) can't be judged, so it counts.
const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const HEAD_RULE = /^(HEAD|worktrees(\/[^/]+(\/HEAD)?)?)$/;
export function headMoved(paths, root, repo = null) {
  const at = norm(root);
  const inRepo = repo ? norm(repo) : null;
  for (const p of paths ?? []) {
    const path = norm(p);
    const base = path.startsWith(`${at}/`) ? at : inRepo && path.startsWith(`${inRepo}/`) ? inRepo : null;
    if (!base) return true; // the root or the repo's own folder (refresh everything), or a path under neither
    if (HEAD_RULE.test(path.slice(base.length + 1))) return true;
  }
  return false;
}

// The no-repo folders to ask git about again: a folder git said holds no repo stays so until something says
// otherwise, and nothing is polled to find out. `before` and `now`: address -> { folder, branch, working }
// at the last render and at this one (`branch`: panes()'s for the agent's pane, which Herdr rechecks at a
// turn's and a command's end; null for a helper without a pane). Something says it may have changed when
// an agent is new, its folder or pane's branch differs, or it went from working to not working (it may
// have run `git init`). Returns the folders of those agents.
export function recheckFolders(before, now) {
  const out = new Set();
  for (const [address, n] of now) {
    if (!n?.folder) continue;
    const b = before?.get(address);
    if (!b || b.folder !== n.folder || (b.branch ?? null) !== (n.branch ?? null) || (b.working && !n.working)) out.add(n.folder);
  }
  return out;
}

// A row's second line at its measured width, in 11px text (a mod can't measure text: 6.3px a
// character, as statWidth() in main.js). The branch gives way first: it takes what the numbers
// (`statW`, 0 for none) leave after " · " (SEP_W), cut with "…", and goes once that's under
// BRANCH_MIN (about five letters and the "…"; a shorter branch, such as "main", needs only its own
// width); then the meter goes, as it did before (`meter` false). With no numbers the branch has
// the whole line, cut but never dropped. `w` null: not measured yet, everything shows.
// Returns { branch: the branch's most px (0: not shown), meter }.
export const SEP_W = 14;
export const BRANCH_MIN = 36;
export const branchWidth = (b) => (b ? Math.ceil(String(b).length * 6.3) + 2 : 0);
export function lineFit(w, statW, branch) {
  if (!branch) return { branch: 0, meter: w == null || w >= statW };
  if (w == null) return { branch: branchWidth(branch), meter: true };
  if (!statW) return { branch: Math.max(0, Math.floor(w)), meter: false };
  const room = Math.floor(w - statW - SEP_W);
  if (room >= Math.min(BRANCH_MIN, branchWidth(branch))) return { branch: Math.min(room, branchWidth(branch)), meter: true };
  return { branch: 0, meter: w >= statW };
}

// --- Projects (ws-spaces' list, shared "workspaces.projects": { ws, rows: [{ path, label, common }] }) ---

// The project an agent's folder belongs to: the deepest project folder it's in, else (a linked worktree
// elsewhere, ~/.herdr/worktrees/…) the first project whose git common dir is the folder's repo (`repo`:
// gitFolders().repo). null: in none of them.
const inside = (folder, path) => folder === path || folder.startsWith(path.endsWith("/") ? path : `${path}/`);
export function projectOf(folder, repo, projects) {
  if (!folder || !Array.isArray(projects)) return null;
  let best = null;
  for (const p of projects) if (p?.path && inside(norm(folder), norm(p.path)) && (!best || p.path.length > best.path.length)) best = p;
  if (best) return best;
  if (repo) return projects.find((p) => p?.common && norm(p.common) === norm(repo)) ?? null;
  return null;
}

// A row's second line at its measured width (`w`, null: not measured yet) with a project before the branch and
// the numbers (`statW`, 0 for none): the branch gives way first, then the project, then the meter (lineFit()'s
// rule with the project as one more piece). With no numbers the project keeps the line (cut, never dropped)
// and the branch goes once it hasn't BRANCH_MIN left. keep: the project gives way last instead ("Started by …", whose
// branch is still told by its start). Returns { project, branch, meter }: each piece's most px (0: not shown).
export const PROJECT_MIN = 36;
export function lineParts(w, statW, project, branch, keep = false) {
  if (!project) return { project: 0, ...lineFit(w, statW, branch) };
  const pw = branchWidth(project), bw = branchWidth(branch);
  if (w == null) return { project: pw, branch: bw, meter: true };
  const room = Math.floor(w - (statW ? statW + SEP_W : 0));
  if (branch && room - Math.min(pw, PROJECT_MIN) - SEP_W >= Math.min(BRANCH_MIN, bw)) {
    const p = Math.min(pw, Math.max(PROJECT_MIN, room - SEP_W - (keep ? Math.min(BRANCH_MIN, bw) : bw)));
    return { project: p, branch: Math.min(bw, room - p - SEP_W), meter: true };
  }
  if (!statW) return { project: Math.max(0, Math.floor(w)), branch: 0, meter: false };
  if (room >= Math.min(PROJECT_MIN, pw)) return { project: Math.min(pw, room), branch: 0, meter: true };
  return { project: 0, branch: 0, meter: w >= statW };
}

// The projects for Grouped by project with the workspace's root first, under the workspace's name (`label`), so an
// agent started in the root (the Projects header's +) is grouped there and not under Other. Projects stay deeper, so
// projectOf() still picks theirs; a root that is a project already isn't added twice.
export function withRoot(projects, root, label) {
  const list = Array.isArray(projects) ? projects : [];
  if (!root || !label) return list;
  const r = norm(root);
  return list.some((p) => norm(p?.path) === r) ? list : [{ path: r, label }, ...list];
}

// Grouped by project: the agents (top rows, in their order) under their project's label, the groups in the
// Projects list's order; an agent in no project under "Other"; another machine's under that machine's name
// (after the projects, before Other). `of(a)`: its project ({ path, label }) or null; `machine(a)`: its
// machine's name or null. Returns [{ id, label, members }].
export function projectGroups(list, projects, of, machine) {
  const groups = new Map();
  const order = [...(projects ?? []).map((p) => `pr-${p.path}`)];
  const labels = new Map((projects ?? []).map((p) => [`pr-${p.path}`, p.label]));
  for (const a of list ?? []) {
    const m = machine(a);
    const p = m ? null : of(a);
    const id = m ? `mc-${m}` : p ? `pr-${p.path}` : "pr-other";
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(a);
    if (m && !labels.has(id)) { labels.set(id, m); order.push(id); }
  }
  order.push("pr-other");
  labels.set("pr-other", "Other");
  return order.filter((id) => groups.has(id)).map((id) => ({ id, label: labels.get(id), members: groups.get(id) }));
}
