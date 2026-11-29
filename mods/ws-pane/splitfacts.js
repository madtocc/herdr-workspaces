// The split picker (a pane header's Split right / Split down) and how a split starts an agent: the
// rules, with no imports so `node` can test them. A copy is in ws-pane (the picker) and ws-switcher
// (a preset started into a split, startPreset()); keep them equal (scripts/sync-from-home.sh checks).

// Herdr's `pane.split { argv }` runs argv as it is, unlike `tab.new`, which starts an agent in the
// person's shell (window.rs agent_argv): this does the same, so the login PATH is loaded and a shell
// stays when the agent exits.
//   platform: window().platform; machine: the space's machine (null: this computer); shell: the
//   person's $SHELL here (null: /bin/zsh on macOS, /bin/sh elsewhere).
export function wrapAgentArgv(argv, { platform = "macos", machine = null, shell = null } = {}) {
  const cmd = (argv ?? []).map(String);
  if (!cmd.length) return cmd;
  if (machine) return remoteLaunch(cmd);
  if (platform === "windows") return ["powershell.exe", "-NoExit", "-Command", powershellLine(cmd)];
  const sh = shell || (platform === "macos" ? "/bin/zsh" : "/bin/sh");
  return unixAgentArgv(sh, cmd, platform === "macos");
}

// window.rs unix_agent_argv: sh, bash, zsh, dash, ksh and fish run it in an interactive (on macOS
// login) shell that stays; any other shell can't read the wrapper, so sh runs it and hands over.
export function unixAgentArgv(sh, cmd, login) {
  const name = String(sh).split("/").pop();
  if (!["sh", "bash", "zsh", "dash", "ksh", "fish"].includes(name)) return ["/bin/sh", "-c", '"$@"; exec "$0" -i', sh, ...cmd];
  const fish = name === "fish";
  const script = fish ? (login ? "command $argv[2..]; exec $argv[1] -li" : "command $argv[2..]; exec $argv[1] -i")
    : (login ? '"$@"; exec "$0" -li' : '"$@"; exec "$0" -i');
  return [sh, login ? "-lic" : "-ic", script, sh, ...cmd];
}

// programs.rs powershell_line: `& 'word' 'word'`, each quote (and its curly kin) doubled.
const PS_QUOTES = ["'", "‘", "’", "‚", "‛"];
export const powershellQuote = (w) => `'${[...String(w)].map((c) => (PS_QUOTES.includes(c) ? c + c : c)).join("")}'`;
export const powershellLine = (cmd) => `& ${cmd.map(powershellQuote).join(" ")}`;

// remote_shell.rs launch: on another machine, that user's shell there, picked by sh.
export function remoteLaunch(cmd) {
  const quote = (s) => s.replace(/'/g, "'\\''");
  const posix = '"$@"; exec "$0" -li', fish = "command $argv[2..]; exec $argv[1] -li", fallback = '"$@"; exec "${SHELL:-sh}" -i';
  const script = `shell=\${SHELL:-/bin/sh}
case "\${shell##*/}" in
  fish) exec "$shell" -lic '${quote(fish)}' "$shell" "$@" ;;
  sh|bash|zsh|dash|ksh) exec "$shell" -lic '${quote(posix)}' "$shell" "$@" ;;
  *) exec sh -c '${quote(fallback)}' sh "$@" ;;
esac`;
  return ["sh", "-c", script, "sh", ...cmd];
}

// The views (ws-tabs' views.js VIEWS, the part the picker needs).
export const VIEWS = {
  changes: { name: "Changes", space: true, icon: "mods/ws-changes/changes.svg" },
  files: { name: "Files", space: true, icon: "mods/ws-files/folder.svg" },
  board: { name: "Board", space: false, icon: "mods/ws-board/board.svg" },
  notes: { name: "Notes", space: false, icon: "mods/ws-notes/notes.svg" },
  worktrees: { name: "Worktrees", space: false, icon: "mods/workspace-chrome/git-branch.svg" },
  history: { name: "History", space: false, icon: "mods/ws-history/history.svg" },
};

// The header's hint: what ⌥ (Alt) with the click does, or the machine a remote space is on.
export const capHint = (platform, machine) => (machine ? machine : platform === "macos" ? "⌥click for shell" : "Alt+click for shell");

// The picker for the state now:
//   direction: "right" | "down"; platform; space: the pane's space ({ id, name, machine, tabs });
//   covered: the shown workspace has no space; ws: the shown workspace ({ id, name, scratch }) or null
//   on(key): the view's add-on is on; panels: Herdr's shared "workspace.panels" (Changes and Files go by it)
//   pills: view keys pinned in the tab bar here; open: view keys already a pane in this tab
//   agents: the agents to offer (installed, not hidden), knownAgents() order ({ key, name, icon, tint, run })
//   presets: the workspace's presets ({ name, command, description, scope }), [] on another machine
//   tabs: the space's other tabs that can move in ({ id, label, icon, tint }): one terminal pane each
// Returns { cap: { title, hint }, groups: [{ id, title, sub, rows }], note }; a row is
// { id, kind: "terminal" | "view" | "agent" | "preset" | "tab", label, icon, tint, hint, tag, ... }.
export function pickerModel({ direction = "right", platform = "macos", space = null, covered = false, ws = null, on = () => true,
  panels = null, pills = [], open = [], agents = [], presets = [], tabs = [] } = {}) {
  const machine = space?.machine ?? null;
  const groups = [{ id: "terminal", title: null, rows: [{ id: "terminal", kind: "terminal", label: "Terminal", icon: "icons/shell.svg", tint: true, hint: "↵" }] }];
  const local = Boolean(space) && !covered && !machine;
  if (local) {
    const enabled = Array.isArray(panels) ? panels : ["files", "changes"];
    const keys = [
      ...["changes", "files"].filter((k) => on(k) && enabled.includes(k)),
      ...(ws ? ["board", "notes", "worktrees", "history"].filter((k) => on(k) && !(k === "worktrees" && ws.scratch)) : on("history") ? ["history"] : []),
    ];
    const rows = keys.map((k) => ({ id: `view:${k}`, kind: "view", key: k, label: VIEWS[k].name, icon: VIEWS[k].icon, tint: true,
      hint: "", tag: open.includes(k) ? "open" : pills.includes(k) ? "pill" : "" }));
    if (rows.length) groups.push({ id: "views", title: "Views", sub: "this tab", rows });
  }
  const agentRows = (agents ?? []).map((a, i) => ({ id: `agent:${a.key}`, kind: "agent", agent: a, label: a.name, icon: a.icon, tint: Boolean(a.tint), hint: i < 9 ? String(i + 1) : "", tag: "" }));
  const presetRows = local ? (presets ?? []).map((p) => ({ id: `preset:${p.name}`, kind: "preset", preset: p, label: p.name, icon: p.icon ?? null, tint: p.tint ?? true, hint: "", tag: "preset" })) : [];
  if (agentRows.length || presetRows.length) groups.push({ id: "agents", title: "Start an agent", sub: "", rows: [...agentRows, ...presetRows] });
  const tabRows = (tabs ?? []).map((c) => ({ id: `tab:${c.id}`, kind: "tab", tab: c, label: c.label, icon: c.icon ?? null, tint: c.tint ?? true, hint: "", tag: "live" }));
  if (tabRows.length) groups.push({ id: "tabs", title: "Move tab here", sub: "", rows: tabRows });
  return {
    cap: { title: direction === "down" ? "Split down" : "Split right", hint: capHint(platform, machine) },
    groups,
    note: machine ? "Views and local presets open full size on another machine's space." : null,
  };
}

// The rows top to bottom (the arrows go through these).
export const pickerRows = (m) => m.groups.flatMap((g) => g.rows);

// The picker's height, px, as ws-pane draws it: 6 padding top and bottom, the header 28, a row 30,
// a group's title 24, a line 9 between groups, the note 44.
export const ROW = 30;
export function pickerHeight(m) {
  let h = 12 + 28;
  m.groups.forEach((g, i) => { h += (i ? 9 : 0) + (g.title ? 24 : 0) + ROW * g.rows.length; });
  if (m.note) h += 9 + 44;
  return h;
}

// The next lit row for up (-1) or down (+1), wrapping; sel: the lit one's id.
export function moveSel(rows, sel, dir) {
  if (!rows.length) return null;
  const at = rows.findIndex((r) => r.id === sel);
  if (at < 0) return rows[dir > 0 ? 0 : rows.length - 1].id;
  return rows[(at + dir + rows.length) % rows.length].id;
}

// What number key n (1 to 9) starts: that agent's row, or null.
export function numberRow(m, n) {
  if (!(n >= 1 && n <= 9)) return null;
  return pickerRows(m).filter((r) => r.kind === "agent")[n - 1] ?? null;
}

// The space's other tabs a split can take in: one pane, a terminal (on the space's machine, as every
// tab of a space is), not this tab. lead(tab): the pane its name and icon come from.
export function movableTabs(space, here, panes, label) {
  return (space?.tabs ?? []).filter((c) => c.id !== here).flatMap((c) => {
    const ps = (panes ?? []).filter((p) => p.tab === c.id);
    if (ps.length !== 1 || !ps[0].terminal) return [];
    const p = ps[0];
    return [{ id: c.id, terminal: p.terminal, pane: p.pane, name: c.named ? c.name : null, label: label ? label(c, p) : c.name, icon: p.program?.icon ?? null, tint: p.program?.tint ?? true }];
  });
}

// A preset's program, past env settings and the launcher (ws-new-menu's programOf), for its icon.
export function programOf(command) {
  const w = String(command ?? "").trim().split(/\s+/).map((x) => x.replace(/^['"]|['"]$/g, ""))
    .filter((x) => x && x !== "env" && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(x) && x.split("/").pop() !== "herdr-ws-agent");
  return (w[0] ?? "").split("/").pop();
}

// The words a preset started into a split runs: its argv with the first message last (as Herdr's
// tab.new adds `task`), then in the person's shell (wrapAgentArgv).
export function splitArgv(argv, task, opts) {
  const cmd = [...(argv ?? [])];
  if (task && String(task).trim()) cmd.push(String(task).trim());
  return wrapAgentArgv(cmd, opts);
}
