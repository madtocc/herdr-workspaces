// Workspace settings > Connectors (wssettings.js draws it as its third tab): this workspace's connected accounts,
// from the switcher's connector store (shared "workspaces.connectors", connfacts.js projection). Nothing here is part
// of Save changes: Connect, Cancel and Rename go at once, as asks to the store (shared "workspaces.connectors.ask").
//
// Top: where the installation's Composio project stands (Set up opens Secrets on a new key kept for the connectors;
// Open Secrets or Check again to repair one). Then the four services, each with its accounts (name, verified identity
// and status, Rename), a sign-in waiting in the browser (Cancel), what the last sign-in came to, and the next action:
// Connect (Add another account), or "Coming in a later update". Connect first shows where the account goes, who
// handles the sign-in and what it may read (connfacts disclosure); Continue in browser starts it for this workspace.
// Each account says who uses it (the always-on agents' projection, shared "workspaces.always"); an expired one says
// when it last read and offers Reconnect (only the same verified identity can finish it). Disconnect first shows what
// stops and what stays (connfacts disconnectPreview); a revocation Composio refused stays listed with Retry. A hold on
// the project's allowance or an account's rate limit says what waits and until when.
//
// Above the list, Accounts | Usage. Accounts also lists agents' one-time lookups waiting for you (Review opens the
// request's prompt, connrequest.js). Usage lists this workspace's usage.jsonl (wssettings loadUsage, every 4 s while
// shown): this month per service (scheduled checks, quiet and with new data apart; lookups allowed and not; their tool
// calls; billing category unknown), then the newest rows (lookups and scheduled reads, or one kind), never content.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { shared, setShared, openOverlay } from "herdr";
import { STORE_KEY, ASK_KEY, ANSWER_KEY, SERVICES, serviceOf, disclosure, identityLabel, connectionNameProblem, dependents, usedByLabel, lastRead, disconnectPreview, holdFor, holdWords,
  askWords, usageWords, usageSummary, usageFrom, USAGE_SHOWN } from "./connfacts.js";

const rid = () => Math.random().toString(36).slice(2, 12).padEnd(8, "0");
const minutesLeft = (at) => Math.max(0, Math.ceil((at - Date.now()) / 60e3));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// 10:20 today, else Dec 20 10:20.
const when = (t) => {
  if (!t) return "never";
  const d = new Date(t), n = new Date(), hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === n.toDateString() ? hm : `${MONTHS[d.getMonth()]} ${d.getDate()} ${hm}`;
};

export function connAsk(dlg, ask, cx) {
  const id = `${Date.now().toString(36)}-${rid()}`;
  const q = shared(ASK_KEY);
  setShared(ASK_KEY, [...(Array.isArray(q) ? q : []), { id, at: Date.now(), ...ask }]);
  dlg.connWaiting = { id, action: ask.action };
  cx?.notify();
  return id;
}

// The answer to this dialog's last ask, once it's there (then forgotten here).
function answered(dlg) {
  const w = dlg.connWaiting;
  if (!w) return null;
  const a = (shared(ANSWER_KEY) ?? {})[w.id];
  if (!a) return null;
  dlg.connWaiting = null;
  return { ...a, action: w.action };
}

export function connectorsView(dlg, t, d, { stop, lit, button }) {
  const store = shared(STORE_KEY);
  const ws = dlg.wsId, wsName = d?.name ?? ws;
  const got = answered(dlg);
  if (got && !got.ok) dlg.connError = got.error ?? "That didn't work";
  if (got?.ok && got.action === "rename") { dlg.connRenaming = null; dlg.connError = null; }
  const mine = store?.ws?.[ws] ?? { connections: [], attempts: [], revoking: [], said: {} };
  const agentsHere = shared("workspaces.always")?.ws?.[ws] ?? null;
  const now = Date.now();
  const project = store?.project ?? null;
  const ready = project?.state === "ready";
  const busy = Boolean(dlg.connWaiting);
  const line = (id, text, tone = "muted") => div().id(id).text_size(12).text_color(t[tone] ?? t.muted).child(text);

  // The disclosure before a sign-in (criterion 2), in place of the list. Without a working project there's no sign-in
  // to explain: the list says how to set it up.
  if (dlg.connStart && store && !ready) dlg.connStart = null;
  if (dlg.connStart) {
    const dis = disclosure({ wsName, service: dlg.connStart });
    return v_flex().flex_1().min_h(0).gap(12)
      .child(div().text_size(14).font_semibold().text_color(t.foreground).child(dis.title))
      .child(v_flex().rounded(10).border_1().border_color(t.border).bg(t.background)
        .children(dis.rows.map(([k, v], i) => h_flex().id(`conn-dis-${i}`).px(12).py(10).gap(12).items_start()
          .when(i > 0, (el) => el.border_t_1().border_color(t.border))
          .child(div().w(120).flex_none().text_size(12.5).text_color(t.muted).child(k))
          .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.foreground).child(v)))))
      .child(line("conn-dis-note", "The sign-in belongs to this workspace even if you switch workspaces before it finishes. It expires after 10 minutes.", "dim"))
      .child(h_flex().gap(8).justify_end()
        .child(button("conn-dis-back", "Back", (cx) => { dlg.connStart = null; cx.notify(); }))
        .child(button("conn-dis-go", dis.go, (cx) => { const service = dlg.connStart; dlg.connStart = null; dlg.connError = null; connAsk(dlg, { action: "connect", ws, service, attempt: `a-${rid()}` }, cx); }, { primary: true, off: !ready || busy })));
  }

  // Disconnect's preview (criterion 10), in place of the list: what stops, what stays. Cancel changes nothing.
  if (dlg.connDisconnect) {
    const c = mine.connections.find((x) => x.id === dlg.connDisconnect);
    if (!c) dlg.connDisconnect = null;
    else {
      const pv = disconnectPreview(c, dependents(agentsHere, c.id));
      return v_flex().flex_1().min_h(0).gap(12)
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child(pv.title))
        .child(div().text_size(12).text_color(t.muted).child(`${serviceOf(c.service)?.name ?? c.service} · ${identityLabel(c)}`))
        .child(v_flex().rounded(10).border_1().border_color(t.border).bg(t.background)
          .children(pv.rows.map(([k, v], i) => h_flex().id(`conn-dc-${i}`).px(12).py(10).gap(12).items_start()
            .when(i > 0, (el) => el.border_t_1().border_color(t.border))
            .child(div().w(120).flex_none().text_size(12.5).text_color(t.muted).child(k))
            .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.foreground).child(v)))))
        .child(h_flex().gap(8).justify_end()
          .child(button("conn-dc-cancel", "Keep connected", (cx) => { dlg.connDisconnect = null; cx.notify(); }))
          .child(button("conn-dc-go", pv.go, (cx) => { const id = dlg.connDisconnect; dlg.connDisconnect = null; dlg.connError = null; connAsk(dlg, { action: "disconnect", ws, connection: id }, cx); }, { danger: true, off: busy })));
    }
  }

  const openSecrets = (preset) => openOverlay({ mod: "ws-vault", kind: "dialog", modal: true, width: 940, height: 680, props: { workspace: ws, ...(preset ? { preset: "composio" } : {}) } });
  const head = !store
    ? line("conn-loading", "Reading connections…")
    : v_flex().id("conn-project").gap(8).px(12).py(10).rounded(10).border_1().flex_none()
      .border_color(ready ? t.border : project?.state === "missing" ? t.input : t.working).bg(ready ? t.background : t.raised)
      .child(div().text_size(12.5).text_color(ready ? t.muted : t.foreground).child(project?.words ?? ""))
      .when(project?.action === "setup", (el) => el.child(h_flex().child(button("conn-setup", "Set up", () => openSecrets(true), { primary: true }))))
      .when(project?.action === "open-secrets", (el) => el.child(h_flex().child(button("conn-secrets", "Open Secrets", () => openSecrets(true), { primary: true }))))
      .when(project?.action === "verify", (el) => el.child(h_flex().child(button("conn-verify", "Check again", (cx) => connAsk(dlg, { action: "verify" }, cx), { off: busy }))))
      // The project's allowance used up: every connected account waits (local sources go on), until when.
      .when(Boolean(store?.holds?.project && now < store.holds.project.until), (el) => el.child(div().id("conn-hold").text_size(12).text_color(t.working).child(holdWords(store.holds.project)))
        .when(ready, (e2) => e2.child(h_flex().child(button("conn-hold-check", "Try now", (cx) => connAsk(dlg, { action: "verify" }, cx), { small: true, off: busy })))));

  // Accounts | Usage.
  const paneBtn = (id, label) => h_flex().id(`conn-pane-${id}`).h(28).px(12).items_center().rounded(7).cursor_pointer().text_size(12.5)
    .bg((dlg.connPane ?? "accounts") === id ? t.selected : t.raised).text_color((dlg.connPane ?? "accounts") === id ? t.foreground : t.muted)
    .on_click((_e, cx) => { dlg.connPane = id; if (id === "usage") dlg.loadUsage?.(cx, true); cx.notify(); }).child(label);
  const panes = h_flex().id("conn-panes").gap(6).flex_none().child(paneBtn("accounts", "Accounts")).child(paneBtn("usage", "Usage"));
  if (dlg.connPane === "usage") return v_flex().flex_1().min_h(0).gap(10).child(panes).child(usageView(dlg, t, { line, agentsHere }));

  // Agents' one-time lookups waiting for the person here: Review opens the prompt (the only place they're answered).
  const asks = (mine.requests ?? []).filter((r) => r.state === "pending").sort((a, b) => a.at - b.at);
  const askList = asks.length ? v_flex().id("conn-asks").rounded(10).border_1().border_color(t.working).bg(t.raised).flex_none()
    .child(div().px(12).pt(9).pb(4).text_size(12.5).font_semibold().text_color(t.foreground).child(`Waiting for you: ${asks.length === 1 ? "an agent asks" : `${asks.length} agents ask`} to read once`))
    .children(asks.slice(0, 6).map((r, i) => h_flex().id(`conn-ask-${i}`).px(12).py(7).gap(10).items_center().border_t_1().border_color(t.border)
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(12.5).text_color(t.foreground).child(`${r.who ?? r.agent}: ${askWords(r)}`))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child(`${serviceOf(r.service)?.name ?? r.service} · ${r.agent} · terminal ${r.terminal} · ${minutesLeft(r.expiresAt)} min left`)))
      .child(button(`conn-ask-review-${i}`, "Review", () => openOverlay({ mod: "ws-spaces", kind: "dialog", modal: true, width: 560, height: 640, props: { connectorRequest: { ws, id: r.id } } }), { small: true, primary: true }))))
    : null;

  const rows = SERVICES.map((s) => {
    const conns = mine.connections.filter((c) => c.service === s.id);
    const waiting = mine.attempts.filter((a) => a.service === s.id);
    const said = Object.entries(mine.said ?? {}).map(([, v]) => v).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
    const action = !s.ready ? div().flex_none().text_size(12).text_color(t.dim).child("Coming in a later update")
      : button(`conn-add-${s.id}`, conns.length ? "Add another account" : "Connect", (cx) => { dlg.connStart = s.id; dlg.connError = null; cx.notify(); },
        { small: true, primary: ready && !conns.length, off: !ready || busy || waiting.length > 0 });
    const accounts = conns.map((c, i) => {
      const renaming = dlg.connRenaming === c.id;
      const nameProblem = renaming ? connectionNameProblem(dlg.connNameIn.value(), mine.connections, c.id) : null;
      const deps = dependents(agentsHere, c.id);
      const expired = c.status === "expired";
      const rate = holdFor({ connections: store?.holds?.connections ?? {} }, ws, c.id, now);
      const reconnecting = waiting.some((a) => a.for === c.id);
      // Who uses it (agents by name when there are several); an expired one, when it last read.
      const names = [...new Set(deps.map((d) => d.agentName))];
      const uses = names.length > 1 ? `${usedByLabel(deps)}: ${names.join(", ")}` : usedByLabel(deps);
      const stateWords = expired ? "Sign-in expired" : c.status === "connected" ? (rate ? `Rate limited until ${when(rate.until)}` : "Connected") : "Needs attention";
      const row = h_flex().id(`conn-${c.id}`).gap(10).items_center()
        .child(renaming
          ? h_flex().flex_1().min_w(0).gap(8).items_center()
            .child(h_flex().id(stop("ws-set-conn-name", () => dlg.connNameIn.focus())).w(200).h(28).items_center()
              .child(Input.new(dlg.connNameIn).w_full().h(28).px(8).rounded(6).border_1().border_color(lit("ws-set-conn-name") ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
            .when(Boolean(nameProblem), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.blocked).child(nameProblem)))
          : v_flex().flex_1().min_w(0)
            .child(div().truncate().text_size(12.5).font_medium().text_color(t.foreground).child(c.name))
            .child(div().truncate().text_size(11.5).text_color(t.muted).child(`${identityLabel(c)}`))
            .child(div().id(`conn-uses-${c.id}`).truncate().text_size(11.5).text_color(t.dim).child(uses)))
        .child(div().flex_none().text_size(11.5).text_color(c.status === "connected" && !rate ? t.muted : t.working).child(stateWords))
        .children(renaming
          ? [button(`conn-ren-cancel-${i}`, "Cancel", (cx) => { dlg.connRenaming = null; cx.notify(); }, { small: true }),
            button(`conn-ren-save-${i}`, "Save", (cx) => connAsk(dlg, { action: "rename", ws, connection: c.id, name: dlg.connNameIn.value() }, cx), { small: true, primary: true, off: Boolean(nameProblem) || busy })]
          : [
            ...(c.status !== "connected" ? [button(`conn-recon-${i}`, "Reconnect", (cx) => { dlg.connError = null; connAsk(dlg, { action: "reconnect", ws, connection: c.id, attempt: `a-${rid()}` }, cx); }, { small: true, primary: true, off: !ready || busy || reconnecting })] : []),
            button(`conn-ren-${i}`, "Rename", (cx) => { dlg.connRenaming = c.id; dlg.connNameIn.set_value(c.name); dlg.connNameIn.focus(); cx.notify(); }, { small: true, off: busy }),
            button(`conn-dc-${i}`, "Disconnect", (cx) => { dlg.connDisconnect = c.id; dlg.connError = null; cx.notify(); }, { small: true, off: busy }),
          ]);
      return v_flex().id(`conn-acc-${c.id}`).pl(28).pr(12).py(8).gap(4).border_t_1().border_color(t.border)
        .child(row)
        .when(expired, (el) => el.child(div().id(`conn-exp-${c.id}`).text_size(11.5).text_color(t.working)
          .child(`Sign-in expired${c.expiredAt ? ` ${when(c.expiredAt)}` : ""} · Last successful read ${when(lastRead(deps))}. Reconnect signs in to this same account; its sources keep their approval and place.`)));
    });
    // Disconnected here, Composio's sign-in not revoked yet: why, and Retry. Access here stays off meanwhile.
    const revoking = (mine.revoking ?? []).filter((r) => r.service === s.id).map((r, i) => h_flex().id(`conn-rev-${s.id}-${i}`).pl(28).pr(12).py(8).gap(10).items_center().border_t_1().border_color(t.border)
      .child(div().flex_1().min_w(0).text_size(12).text_color(r.error ? t.blocked : t.muted)
        .child(r.error ? `${r.name} is disconnected here, but Composio hasn't revoked its sign-in: ${r.error}. Nothing reads through it.` : `${r.name} is disconnected here; revoking its sign-in at Composio…`))
      .when(Boolean(r.error), (el) => el.child(button(`conn-rev-retry-${s.id}-${i}`, "Retry", (cx) => connAsk(dlg, { action: "revoke", ws, connection: r.id }, cx), { small: true, off: busy || !ready }))));
    const pending = waiting.map((a, i) => h_flex().id(`conn-wait-${s.id}-${i}`).pl(28).pr(12).py(8).gap(10).items_center().border_t_1().border_color(t.border)
      .child(svg("mods/workspace-chrome/spinner.svg").size(13).flex_none().text_color(t.muted))
      .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.foreground).child(`Waiting for you to sign in${a.for ? ` again to ${conns.find((c) => c.id === a.for)?.name ?? s.name}` : ` to ${s.name}`} in your browser · ${minutesLeft(a.expiresAt)} min left`))
      .child(button(`conn-wait-cancel-${s.id}-${i}`, "Cancel", (cx) => connAsk(dlg, { action: "cancel", ws, attempt: a.id }, cx), { small: true, off: busy })));
    const outcome = s.ready && said && Date.now() - (said.at ?? 0) < 10 * 60e3 && !waiting.length
      ? div().id(`conn-said-${s.id}`).pl(28).pr(12).py(6).border_t_1().border_color(t.border).text_size(12).text_color(said.ok ? t.muted : t.blocked)
        .child(said.ok ? `${said.name ?? "The account"} ${said.reused ? said.accessChanged ? "signed in again with other access: approve its sources again in each agent's Setup" : "signed in again: its sources keep their approval and place" : "is connected"}.` : said.error)
      : null;
    return v_flex().id(`conn-svc-${s.id}`).flex_none()
      .child(h_flex().px(12).py(10).gap(10).items_center()
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(13).font_semibold().text_color(s.ready ? t.foreground : t.muted).child(s.name))
          .child(div().truncate().text_size(11.5).text_color(t.dim).child(s.what)))
        .child(action))
      .children(accounts).children(pending).children(revoking)
      .when(Boolean(outcome), (el) => el.child(outcome));
  });

  return v_flex().flex_1().min_h(0).gap(10)
    .child(panes)
    .child(head)
    .when(Boolean(askList), (el) => el.child(askList))
    .when(Boolean(dlg.connError), (el) => el.child(line("conn-error", dlg.connError, "blocked")))
    .child(v_flex().id("conn-list").flex_grow_0().flex_shrink_1().min_h(0).overflow_y_scrollbar().rounded(10).border_1().border_color(t.border).bg(t.background)
      .children(rows.map((r, i) => r.when(i > 0, (el) => el.border_t_1().border_color(t.border)))))
    .child(div().flex_none().text_size(12).text_color(t.dim)
      .child(`Accounts connected here are ${wsName}'s only. Always-on agents pick one by name in Setup; connecting never starts a watch.`));
}

// Connectors > Usage: this month per service, then the newest rows. Words only, never a payload.
const startOfMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
function usageView(dlg, t, { line, agentsHere }) {
  const u = dlg.usage;
  if (!u) return line("conn-usage-loading", "Reading usage…");
  // Scheduled rows name an agent and a source by id: their names from the always-on projection.
  const agents = new Map((agentsHere?.agents ?? []).map((a) => [a.id, a]));
  const named = (r) => (r.kind !== "scheduled" ? r : { ...r, agentName: agents.get(r.agent)?.name ?? r.agent, sourceTitle: (agents.get(r.agent)?.sources ?? []).find((s) => s.id === r.source)?.title ?? r.source });
  const month = startOfMonth();
  const sum = usageSummary(u.rows, month);
  // The records may start after the 1st (nothing older was written, or the file was trimmed): "This month" says from when.
  const from = usageFrom(u.rows, month);
  const since = from == null ? null : `${new Date(from).getDate()} ${MONTHS[new Date(from).getMonth()]}`;
  const n = (x, one, many) => `${x} ${x === 1 ? one : many}`;
  // Services used this month, a row each; the others in one line.
  const used = SERVICES.filter((s) => { const o = sum[s.id]; return o.quiet.n + o.data.n + o.stopped.n + o.allowed.n + o.other.n > 0; });
  const idle = SERVICES.filter((s) => !used.includes(s)).map((s) => s.name);
  const svcRows = used.map((s) => {
    const o = sum[s.id];
    const sched = o.quiet.n + o.data.n + o.stopped.n;
    const parts = [];
    if (sched) parts.push(`Scheduled: ${n(sched, "check", "checks")}, ${n(o.quiet.calls + o.data.calls + o.stopped.calls, "call", "calls")} (nothing new ${n(o.quiet.n, "check", "checks")} · ${o.quiet.calls}; with new data ${n(o.data.n, "check", "checks")} · ${o.data.calls}${o.stopped.n ? `; stopped ${o.stopped.n} · ${o.stopped.calls}` : ""})`);
    const lk = [o.allowed.n ? `${o.allowed.n} allowed · ${n(o.allowed.calls, "call", "calls")}` : null, o.other.n ? `${o.other.n} not allowed · ${n(o.other.content, "content call", "content calls")}` : null].filter(Boolean);
    if (lk.length) parts.push(`Lookups: ${lk.join("; ")}`);
    return h_flex().id(`conn-usum-${s.id}`).px(12).py(6).gap(12).items_start().border_t_1().border_color(t.border)
      .child(div().w(120).flex_none().text_size(12.5).font_medium().text_color(t.foreground).child(s.name))
      .child(v_flex().flex_1().min_w(0).child(div().text_size(12).text_color(t.muted).child(parts.join(" · ")))
        .child(div().text_size(11.5).text_color(t.dim).child("Billing category: unknown (not verified with Composio)")));
  });
  const kind = dlg.usageKind ?? "all";
  const chip = (id, label) => h_flex().id(`conn-ukind-${id}`).h(24).px(10).items_center().rounded(6).cursor_pointer().text_size(12)
    .bg(kind === id ? t.selected : t.background).text_color(kind === id ? t.foreground : t.muted).on_click((_e, cx) => { dlg.usageKind = id; cx.notify(); }).child(label);
  const list = u.rows.filter((r) => kind === "all" || (kind === "lookups" ? r.kind === "lookup" : r.kind === "scheduled"));
  const shown = list.slice(0, USAGE_SHOWN).map(named);
  const hm = (t0) => { const d = new Date(t0), now = new Date(); const h = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; return d.toDateString() === now.toDateString() ? h : `${d.getDate()}/${d.getMonth() + 1} ${h}`; };
  const rows = shown.map((r, i) => {
    const w = usageWords(r);
    return h_flex().id(`conn-urow-${i}`).px(12).py(7).gap(10).items_start().when(i > 0, (el) => el.border_t_1().border_color(t.border))
      .child(div().w(64).flex_none().text_size(12).text_color(t.muted).child(hm(r.at)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(12.5).text_color(t.foreground).child(`${w.who} · ${w.account} · ${w.scope}`))
        .child(div().truncate().text_size(11.5).text_color(r.outcome === "reading" || r.outcome === "failed" ? t.blocked : t.muted).child(`${w.decision} · ${w.outcome} · ${w.calls}`)));
  });
  return v_flex().flex_1().min_h(0).gap(10)
    .child(v_flex().id("conn-usum").rounded(10).border_1().border_color(t.border).bg(t.background).flex_none()
      .child(div().id("conn-usum-title").px(12).py(8).text_size(12.5).font_semibold().text_color(t.foreground)
        .when(since !== null, (el) => el.tooltip(`The first record kept here is from ${since}: nothing was written before it, or ~/.herdr/connectors/<workspace>/usage.jsonl dropped its oldest lines.`))
        .child(since === null ? "This month" : `This month from ${since}`))
      .children(svcRows)
      .when(idle.length > 0, (el) => el.child(div().id("conn-usum-idle").px(12).py(6).border_t_1().border_color(t.border).text_size(12).text_color(t.dim)
        .child(`Nothing yet: ${idle.join(", ")}`))))
    .child(div().flex_none().text_size(11.5).text_color(t.dim).child("Calls are the tool calls Herdr made through your Composio project; compare them with the project's usage at composio.dev. Which allowance they count against isn't verified."))
    .child(h_flex().gap(6).flex_none().child(chip("all", "All")).child(chip("lookups", "Lookups")).child(chip("scheduled", "Scheduled reads")))
    .child(v_flex().id("conn-ulist").flex_grow_0().flex_shrink_1().min_h(0).overflow_y_scrollbar().rounded(10).border_1().border_color(t.border).bg(t.background)
      .children(rows.length ? rows : [div().id("conn-uempty").px(12).py(10).text_size(12.5).text_color(t.muted).child("Nothing recorded yet.")]))
    .when(list.length > USAGE_SHOWN, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${list.length - USAGE_SHOWN} older rows aren't shown here; they're in ~/.herdr/connectors/<workspace>/usage.jsonl.`)));
}
