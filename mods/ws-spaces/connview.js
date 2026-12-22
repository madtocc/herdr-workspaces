// Workspace settings > Connectors (wssettings.js draws it as its third tab): this workspace's connected accounts,
// from the switcher's connector store (shared "workspaces.connectors", connfacts.js projection). Nothing here is part
// of Save changes: Add, Save, Cancel, Rename, Check again and Remove go at once, as asks to the store (shared
// "workspaces.connectors.ask").
//
// Top: what this Mac has to read through: its Claude accounts (Settings > Accounts) and gh's logins, when they were last
// looked at, and Check again. Then the four services, each with its accounts (name, identity, the Claude
// account it's read through, who uses it, its state, Rename, Remove) and the next action: Add account, or why no
// account can be added (no Claude account, the claude.ai connector not authorized for any, gh not signed in) with the
// way to fix it (Settings > Accounts, claude.ai's connectors, gh auth login). Herdr asks for no key, token or password.
// Add: pick one of the Claude accounts whose connector answers (none preselected); Herdr runs an identity read (a short
// Claude run on Haiku, only the profile tool) and shows who the account is in the service; the person names it and
// saves it, or cancels (nothing changes). GitHub: pick one of gh's signed-in logins instead; the identity read is
// GitHub's GET user through gh as that login (no model), and gh's active account isn't switched. An account whose connector stopped answering or that reported another
// identity says why, when it last read, and Check again. Remove first shows what stops and what stays (connfacts
// disconnectPreview). A plan limit on a Claude account or a rate limit says what waits and until when.
// Gmail's connector doesn't name its account, so its address is never called verified: "Sends mail as" and how Herdr
// knows it (GMAIL_NOTE); with several senders the person picks the account's own (none picked for them), and one that
// starts sending as another address stops until the person says it's the same mailbox.
// Every control goes through stop() (Tab's walk, in drawn order: build them in that order) and lit().
//
// Above the list, Accounts | Usage. Accounts also lists agents' one-time lookups waiting for you (Review opens the
// request's prompt, connrequest.js). Usage lists this workspace's usage.jsonl (wssettings loadUsage, every 4 s while
// shown): this month per service (scheduled checks, quiet and with new data apart, with their read runs; lookups allowed
// and not), then the newest rows (lookups and scheduled reads, or one kind), never content.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { shared, setShared, openOverlay, run } from "herdr";
import { STORE_KEY, ASK_KEY, ANSWER_KEY, SERVICES, serviceOf, identityLabel, connectionNameProblem, dependents, usedByLabel, lastRead, disconnectPreview, holdFor, holdWords,
  askWords, usageWords, USAGE_SHOWN, serviceNeed, usableAccounts, viaLabel, CLAUDE_CONNECTORS_URL, toolWords, READ_MODEL, connectionTrouble, GMAIL_NOTE, identityMatches, uniqueName, seenKey } from "./connfacts.js";

// A label as wide as the widest of its words (Check again / Checking…; Save changes / Saving… / Retry save), so the
// buttons beside it don't move as it changes.
export const steady = (shown, all) => v_flex().items_center().child(div().child(shown))
  .children(all.filter((w) => w !== shown).map((w) => div().h(0).overflow_hidden().invisible().child(w)));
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

// Settings on Accounts (ws-settings), as ws-status opens it.
function openAccounts(cx) {
  const at = Date.now();
  setShared("workspaces.settings.section", { id: "accounts", at });
  run("mod.open", { name: "ws-settings" });
  cx?.timer?.after(400, () => { if (shared("workspaces.settings.section")?.at === at) run("mod.open", { name: "ws-settings" }); });
}

export function connectorsView(dlg, t, d, { stop, lit, button }) {
  const store = shared(STORE_KEY);
  const ws = dlg.wsId, wsName = d?.name ?? ws;
  const got = answered(dlg);
  if (got && !got.ok) { dlg.connError = got.error ?? "That didn't work"; if (got.action === "identify" && dlg.connAdd) dlg.connAdd.step = "pick"; }
  if (got?.ok) dlg.connError = null;
  if (got?.ok && got.action === "rename") dlg.connRenaming = null;
  if (got?.ok && got.action === "identify" && dlg.connAdd) { dlg.connAdd = { ...dlg.connAdd, step: "named", pending: got.pending }; dlg.connNameIn.set_value(got.pending?.suggested ?? ""); dlg.connNameIn.focus(); }
  if (got?.ok && (got.action === "add" || got.action === "cancel")) { dlg.connAdd = null; if (got.action === "add") dlg.connSaid = `${got.connection?.name ?? "The account"} is added to ${wsName}.`; }
  const mine = store?.ws?.[ws] ?? { connections: [], pending: [] };
  const accounts = store?.accounts ?? null;
  const agentsHere = shared("workspaces.always")?.ws?.[ws] ?? null;
  const now = Date.now();
  const busy = Boolean(dlg.connWaiting);
  const line = (id, text, tone = "muted") => div().id(id).text_size(12).text_color(t[tone] ?? t.muted).child(text);
  const rowsBox = (rows, idp) => v_flex().rounded(10).border_1().border_color(t.border).bg(t.background)
    .children(rows.map(([k, v], i) => h_flex().id(`${idp}-${i}`).px(12).py(10).gap(12).items_start()
      .when(i > 0, (el) => el.border_t_1().border_color(t.border))
      .child(div().w(120).flex_none().text_size(12.5).text_color(t.muted).child(k))
      .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.foreground).child(v))));
  // One of a list to pick from (a Claude account, a gh login, an address): ✓ on the picked one, the accent border on the lit one.
  const pickRow = (id, label, on, pick, { note = null, off = false } = {}) => {
    if (!off) stop(id, pick);
    return h_flex().id(id).h(32).px(10).gap(8).items_center().rounded(6).border_1()
      .border_color(lit(id) ? t.accent : on ? t.input : t.border).when(on, (el) => el.bg(t.selected))
      .when(!off, (el) => el.cursor_pointer().hover((st) => st.bg(t.selected)).on_click((_e, cx) => { dlg.focus = id; pick(cx); }))
      .child(div().w(14).flex_none().text_color(on ? t.accent : t.dim).child(on ? "✓" : "○"))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(label))
      .when(Boolean(note), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.muted).child(note)));
  };

  // Adding an account (criterion 2), in place of the list: the Claude account, then who it is, then its name.
  if (dlg.connAdd) {
    const a = dlg.connAdd, s = serviceOf(a.service), gh = s?.via === "gh";
    const usable = usableAccounts(accounts, a.service);
    const back = (cx) => { if (a.pending?.id) connAsk(dlg, { action: "cancel", ws, pending: a.pending.id }, cx); else { dlg.connAdd = null; dlg.connError = null; cx.notify(); } };
    const head = v_flex().gap(4).child(div().text_size(14).font_semibold().text_color(t.foreground).child(`Add a ${s?.name ?? ""} account to ${wsName}`))
      .child(line("conn-add-sub", gh ? `${wsName} only: other workspaces don't see it. Herdr reads it through gh, as the login you pick, without switching gh's active account. It asks for no password or token.`
        : `${wsName} only: other workspaces don't see it. Herdr reads it through the Claude account you pick, with that account's claude.ai ${s?.name} connector. It asks for no password or token.`, "dim"));
    if (a.step === "named" && a.pending) {
      const p = a.pending;
      // A Gmail account whose sent mail comes from several addresses: which one is its own is the person's to say.
      const senders = a.service === "gmail" ? p.identity.senders ?? [] : [], several = senders.length > 1;
      const own = several ? a.address ?? null : p.identity.user;
      const already = several ? mine.connections.find((c) => c.service === p.service && own && identityMatches(c.identity, { ...p.identity, user: own }))?.name : p.already;
      const nameProblem = already ? `Already in ${wsName} as ${already}` : connectionNameProblem(dlg.connNameIn.value(), mine.connections, null);
      // The name offered follows the picked address, unless the person typed one.
      const pickSender = (x) => (cx) => {
        const offered = a.offered ?? p.suggested ?? "", next = uniqueName(x, mine.connections);
        if (dlg.connNameIn.value() === offered) dlg.connNameIn.set_value(next);
        dlg.connAdd = { ...a, address: x, offered: next }; dlg.connError = null; cx.notify();
      };
      return v_flex().flex_1().min_h(0).gap(12).child(head)
        .child(v_flex().id("conn-add-body").flex_1().min_h(0).overflow_y_scrollbar().gap(10)
        .child(rowsBox([
          ...(gh ? [["Verified as", `@${p.identity.userName} on GitHub (user id ${p.identity.user})`]]
            : a.service === "slack" ? [["Verified as", `${p.identity.userName} (${p.identity.user})`], ["Slack workspace", p.identity.teamName], ...(p.identity.email ? [["Email", p.identity.email]] : [])]
              : a.service === "gmail" ? [["Sends mail as", several ? `${senders.length} addresses, ${p.identity.top} the most` : p.identity.user], ["Not verified", `${GMAIL_NOTE}. Save it only if that's the mailbox you mean.`]]
                : [["Verified as", p.identity.user]]),
          ["Read through", viaLabel(p.via, accounts)],
        ], "conn-add-who"))
        .when(several, (el) => el.child(div().text_size(12.5).font_medium().text_color(t.foreground).child("Which address is this account's own?"))
          .child(v_flex().gap(4).children(senders.map((x, i) => pickRow(`conn-add-from-${i}`, x, own === x, pickSender(x), { off: busy })))))
        .child(div().text_size(12).text_color(t.muted).child("Name it (agents' Setup shows this name)"))
        .child(h_flex().id(stop("ws-set-conn-name", () => dlg.connNameIn.focus())).w(260).h(30).items_center()
          .child(Input.new(dlg.connNameIn).w_full().h(30).px(8).rounded(6).border_1().border_color(lit("ws-set-conn-name") ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
        .when(Boolean(nameProblem), (el) => el.child(line("conn-add-name-why", nameProblem, "blocked")))
        .when(Boolean(dlg.connError), (el) => el.child(line("conn-error", dlg.connError, "blocked")))
        .child(line("conn-add-expire", `Not saved until you press Save (this check is kept ${minutesLeft(p.expiresAt)} more minutes). Saving starts no watch: agents pick the account in Setup.`, "dim")))
        .child(h_flex().flex_none().gap(8).justify_end()
          .child(button("conn-add-cancel", "Cancel", back, { off: busy }))
          .child(button("conn-add-save", "Save", (cx) => connAsk(dlg, { action: "add", ws, pending: p.id, name: dlg.connNameIn.value(), ...(several ? { address: own } : {}) }, cx), { primary: true, off: busy || !own || Boolean(nameProblem) })));
    }
    const reading = a.step === "reading" && busy;
    // GitHub: the logins gh is signed in to (none picked for the person).
    if (gh) {
      const logins = accounts?.gh?.logins ?? [];
      return v_flex().flex_1().min_h(0).gap(12).child(head)
        .child(v_flex().id("conn-add-body").flex_1().min_h(0).overflow_y_scrollbar().gap(10)
        .child(div().text_size(12.5).font_medium().text_color(t.foreground).child("Which gh login?"))
        .child(v_flex().gap(4).children(logins.map((l) => pickRow(`conn-add-gh-${l}`, `gh: ${l}`, a.login === l, (cx) => { dlg.connAdd = { ...a, login: l }; cx.notify(); }, { note: "signed in", off: reading }))))
        .when(!logins.length, (el) => el.child(line("conn-add-none", serviceNeed(accounts, a.service)?.words ?? "gh isn't signed in to GitHub: run gh auth login in a terminal, then Check again.", "blocked")))
        .child(line("conn-add-how", "Herdr asks GitHub who that login is (one GET call through gh, no model) and shows it before anything is saved. gh's active account stays as it is.", "dim"))
        .when(reading, (el) => el.child(h_flex().gap(8).items_center().child(svg("mods/workspace-chrome/spinner.svg").size(13).flex_none().text_color(t.muted))
          .child(div().text_size(12.5).text_color(t.foreground).child("Reading who this login is on GitHub…"))))
        .when(Boolean(dlg.connError), (el) => el.child(line("conn-error", dlg.connError, "blocked"))))
        .child(h_flex().flex_none().gap(8).justify_end()
          .child(button("conn-add-back", "Cancel", (cx) => { dlg.connAdd = null; dlg.connError = null; cx.notify(); }, { off: reading }))
          .child(button("conn-add-read", "Check identity", (cx) => { const pending = `p-${rid()}`; dlg.connAdd = { ...a, step: "reading", pendingId: pending }; dlg.connError = null; connAsk(dlg, { action: "identify", ws, service: a.service, login: a.login, pending }, cx); },
            { primary: true, off: busy || !a.login || !logins.includes(a.login) })));
    }
    const others = (accounts?.claude ?? []).filter((x) => !usable.some((u) => u.id === x.id));
    return v_flex().flex_1().min_h(0).gap(12).child(head)
      .child(v_flex().id("conn-add-body").flex_1().min_h(0).overflow_y_scrollbar().gap(10)
      .child(div().text_size(12.5).font_medium().text_color(t.foreground).child("Which Claude account?"))
      .child(v_flex().gap(4).children(usable.map((x) => pickRow(`conn-add-acc-${x.id}`, `Claude: ${x.label}`, a.account === x.id, (cx) => { dlg.connAdd = { ...a, account: x.id }; cx.notify(); }, { note: `${s?.name} connector answers`, off: reading }))))
      .children(others.map((x) => line(`conn-add-off-${x.id}`, `Claude: ${x.label} · ${x.signedIn === false ? "signed out" : x.servers?.[a.service] === "needs-auth" ? `its ${s?.name} connector isn't authorized` : x.servers?.[a.service] ? `its ${s?.name} connector isn't available` : "not looked at yet"}`, "dim")))
      .when(!usable.length, (el) => el.child(line("conn-add-none", serviceNeed(accounts, a.service)?.words ?? "No Claude account can read it yet.", "blocked")))
      .child(line("conn-add-how", `Herdr runs one identity read on that account (a short Claude run on ${READ_MODEL === "haiku" ? "Haiku" : READ_MODEL}, allowed only ${toolWords(a.service, "identity")}) and shows who it is before anything is saved.`, "dim"))
      .when(reading, (el) => el.child(h_flex().gap(8).items_center().child(svg("mods/workspace-chrome/spinner.svg").size(13).flex_none().text_color(t.muted))
        .child(div().text_size(12.5).text_color(t.foreground).child(`Reading who this account is in ${s?.name}…`))))
      .when(Boolean(dlg.connError), (el) => el.child(line("conn-error", dlg.connError, "blocked"))))
      .child(h_flex().flex_none().gap(8).justify_end()
        .child(button("conn-add-back", "Cancel", (cx) => { dlg.connAdd = null; dlg.connError = null; cx.notify(); }, { off: reading }))
        .child(button("conn-add-read", "Check identity", (cx) => { const pending = `p-${rid()}`; dlg.connAdd = { ...a, step: "reading", pendingId: pending }; dlg.connError = null; connAsk(dlg, { action: "identify", ws, service: a.service, account: a.account, pending }, cx); },
          { primary: true, off: busy || !a.account || !usable.some((u) => u.id === a.account) })));
  }

  // Remove's preview (criterion 10), in place of the list: what stops, what stays. Cancel changes nothing.
  if (dlg.connDisconnect) {
    const c = mine.connections.find((x) => x.id === dlg.connDisconnect);
    if (!c) dlg.connDisconnect = null;
    else {
      const pv = disconnectPreview(c, dependents(agentsHere, c.id), accounts);
      return v_flex().flex_1().min_h(0).gap(12)
        .child(div().flex_none().text_size(14).font_semibold().text_color(t.foreground).child(pv.title))
        .child(div().text_size(12).text_color(t.muted).child(`${serviceOf(c.service)?.name ?? c.service} · ${identityLabel(c)} · ${viaLabel(c.via, accounts)}`))
        .child(v_flex().id("conn-dc-body").flex_1().min_h(0).overflow_y_scrollbar().child(rowsBox(pv.rows, "conn-dc")))
        .child(h_flex().flex_none().gap(8).justify_end()
          .child(button("conn-dc-cancel", "Keep it", (cx) => { dlg.connDisconnect = null; cx.notify(); }))
          .child(button("conn-dc-go", pv.go, (cx) => { const id = dlg.connDisconnect; dlg.connDisconnect = null; dlg.connError = null; connAsk(dlg, { action: "disconnect", ws, connection: id }, cx); }, { danger: true, off: busy })));
    }
  }

  // Accounts | Usage. Built before what's under it, and Usage returned first, so Tab walks only what's drawn, in order.
  const paneBtn = (id, label) => {
    const sid = `conn-pane-${id}`, on = (dlg.connPane ?? "accounts") === id;
    const act = (cx) => { dlg.connPane = id; if (id === "usage") dlg.loadUsage?.(cx, true); cx.notify(); };
    stop(sid, act);
    return h_flex().id(sid).h(28).px(12).items_center().rounded(7).border_1().border_color(lit(sid) ? t.accent : "#00000000").cursor_pointer().text_size(12.5)
      .bg(on ? t.selected : t.raised).text_color(on ? t.foreground : t.muted).on_click((_e, cx) => { dlg.focus = sid; act(cx); }).child(label);
  };
  const panes = h_flex().id("conn-panes").gap(6).flex_none().child(paneBtn("accounts", "Accounts")).child(paneBtn("usage", "Usage"));
  if (dlg.connPane === "usage") return v_flex().flex_1().min_h(0).gap(10).child(panes).child(usageView(dlg, t, { line, agentsHere, stop, lit }));

  // What this Mac reads through: its Claude accounts and gh, when they were looked at, Check again.
  const checking = Boolean(store?.checking);
  const claudeNames = (accounts?.claude ?? []).filter((x) => x.signedIn !== false).map((x) => x.label);
  const head = !store
    ? line("conn-loading", "Reading connections…")
    : v_flex().id("conn-macs").gap(6).px(12).py(10).rounded(10).border_1().flex_none().border_color(t.border).bg(t.background)
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.muted).child(!accounts
          ? (checking ? "Looking at this Mac's Claude accounts and gh…" : "Herdr hasn't looked at this Mac's Claude accounts yet.")
          : `Read through ${claudeNames.length ? `Claude: ${claudeNames.join(", ")}` : "no signed-in Claude account"}${accounts.gh?.logins?.length ? ` · gh: ${accounts.gh.logins.join(", ")}` : ""} · looked at ${when(accounts.at)}`))
        .child(button("conn-look", steady(checking ? "Checking…" : "Check again", ["Check again", "Checking…"]),(cx) => { dlg.connError = null; connAsk(dlg, { action: "accounts" }, cx); }, { small: true, off: checking || busy })))
      .child(div().text_size(11.5).text_color(t.dim).child("Herdr keeps no password or token: each read runs on a Claude account's own claude.ai connectors (or gh), and only that service's read tools are allowed."));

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

  const fixButton = (s, need) => {
    if (!need) return null;
    if (need.fix === "accounts") return button(`conn-fix-${s.id}`, "Open Settings > Accounts", (cx) => openAccounts(cx), { small: true });
    if (need.fix === "claude-connectors") return button(`conn-fix-${s.id}`, "Open claude.ai connectors", (cx) => cx.open_url(CLAUDE_CONNECTORS_URL), { small: true });
    if (need.fix === "check") return button(`conn-fix-${s.id}`, "Check accounts", (cx) => connAsk(dlg, { action: "accounts" }, cx), { small: true, off: checking || busy });
    return null;
  };
  const rows = SERVICES.map((s) => {
    const conns = mine.connections.filter((c) => c.service === s.id);
    const need = serviceNeed(accounts, s.id);
    const action = !s.ready ? null : button(`conn-add-${s.id}`, conns.length ? "Add another account" : "Add account", (cx) => { dlg.connAdd = { service: s.id, step: "pick", account: null }; dlg.connError = null; dlg.connSaid = null; cx.notify(); },
        { small: true, primary: !need && !conns.length, off: Boolean(need) || busy, why: need?.words });
    const fix = s.ready ? fixButton(s, need) : null; // once: each call is a stop of Tab's walk
    const needRow = need && (s.ready || need.why !== "unchecked") ? h_flex().id(`conn-need-${s.id}`).pl(28).pr(12).py(8).gap(10).items_center().border_t_1().border_color(t.border)
      .child(div().flex_1().min_w(0).text_size(12).text_color(s.ready ? t.working : t.dim).child(need.words))
      .when(Boolean(fix), (el) => el.child(fix)) : null;
    const accountsRows = conns.map((c, i) => {
      const renaming = dlg.connRenaming === c.id;
      const nameProblem = renaming ? connectionNameProblem(dlg.connNameIn.value(), mine.connections, c.id) : null;
      const deps = dependents(agentsHere, c.id);
      // What stopped it (the connection's own attention, or what the last look at this Mac's accounts found) and its fix.
      const trouble = connectionTrouble(c, accounts);
      const attention = c.status !== "connected" || Boolean(trouble);
      const last = lastRead(deps);
      const hold = holdFor(store?.holds ?? {}, ws, c.id, now, c.via);
      const names = [...new Set(deps.map((x) => x.agentName))];
      const uses = names.length > 1 ? `${usedByLabel(deps)}: ${names.join(", ")}` : usedByLabel(deps);
      const stateWords = attention ? "Needs attention" : hold ? (hold.kind === "plan" ? "Plan limit reached" : `Rate limited until ${when(hold.until)}`) : "Connected";
      const row = h_flex().id(`conn-${c.id}`).gap(10).items_center()
        .child(renaming
          ? h_flex().flex_1().min_w(0).gap(8).items_center()
            .child(h_flex().id(stop("ws-set-conn-name", () => dlg.connNameIn.focus())).w(200).h(28).items_center()
              .child(Input.new(dlg.connNameIn).w_full().h(28).px(8).rounded(6).border_1().border_color(lit("ws-set-conn-name") ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
            .when(Boolean(nameProblem), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.blocked).child(nameProblem)))
          : v_flex().flex_1().min_w(0)
            .child(div().truncate().text_size(12.5).font_medium().text_color(t.foreground).child(c.name))
            .child(div().truncate().text_size(11.5).text_color(t.muted).child(`${identityLabel(c)} · ${viaLabel(c.via, accounts)}`))
            .child(div().id(`conn-uses-${c.id}`).truncate().text_size(11.5).text_color(t.dim).child(uses)))
        .child(div().flex_none().text_size(11.5).text_color(!attention && !hold ? t.muted : t.working).child(stateWords))
        .children(renaming
          ? [button(`conn-ren-cancel-${i}`, "Cancel", (cx) => { dlg.connRenaming = null; cx.notify(); }, { small: true }),
            button(`conn-ren-save-${i}`, "Save", (cx) => connAsk(dlg, { action: "rename", ws, connection: c.id, name: dlg.connNameIn.value() }, cx), { small: true, primary: true, off: Boolean(nameProblem) || busy })]
          : [
            button(`conn-ren-${i}`, "Rename", (cx) => { dlg.connRenaming = c.id; dlg.connNameIn.set_value(c.name); dlg.connNameIn.focus(); cx.notify(); }, { small: true, off: busy }),
            button(`conn-dc-${i}`, "Remove", (cx) => { dlg.connDisconnect = c.id; dlg.connError = null; cx.notify(); }, { small: true, off: busy }),
          ]);
      return v_flex().id(`conn-acc-${c.id}`).pl(28).pr(12).py(8).gap(4).border_t_1().border_color(t.border)
        .child(row)
        // What stopped, the last good read, then the place to fix it and Check again (criterion 10, F1).
        .when(attention, (el) => el.child(h_flex().id(`conn-att-${c.id}`).gap(10).items_start()
          .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.working)
            .child(`${trouble?.words ?? c.why ?? "It stopped answering"}${c.attentionAt ? ` (seen ${when(c.attentionAt)})` : ""} · ${last ? `Last successful read ${when(last)}` : deps.length ? "No successful read yet" : "No agent reads through it yet"}. ${trouble?.fix === "confirm" ? "Nothing reads through it until you confirm it's the same mailbox; if it isn't, remove it." : "Nothing reads through it until Check again finds the same account."}`))
          // Only for what's shown here: other senders found meanwhile are shown and asked about again.
          .when(trouble?.fix === "confirm", (e2) => e2.child(button(`conn-same-${i}`, "It's the same mailbox", (cx) => { dlg.connError = null; connAsk(dlg, { action: "check", ws, connection: c.id, confirm: seenKey(c.seen) }, cx); }, { small: true, off: busy })))
          .when(trouble?.fix === "accounts", (e2) => e2.child(button(`conn-fix-acc-${i}`, "Open Settings > Accounts", (cx) => openAccounts(cx), { small: true })))
          .when(trouble?.fix === "claude-connectors", (e2) => e2.child(button(`conn-fix-acc-${i}`, "Open claude.ai connectors", (cx) => cx.open_url(CLAUDE_CONNECTORS_URL), { small: true })))
          .child(button(`conn-check-${i}`, "Check again", (cx) => { dlg.connError = null; connAsk(dlg, { action: "check", ws, connection: c.id }, cx); }, { small: true, primary: trouble?.fix !== "confirm", off: busy }))))
        .when(Boolean(hold), (el) => el.child(div().id(`conn-hold-${c.id}`).text_size(11.5).text_color(t.working).child(holdWords(hold, c.name, viaLabel(c.via, accounts)))));
    });
    return v_flex().id(`conn-svc-${s.id}`).flex_none()
      .child(h_flex().px(12).py(10).gap(10).items_center()
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(13).font_semibold().text_color(s.ready ? t.foreground : t.muted).child(s.name))
          .child(div().truncate().text_size(11.5).text_color(t.dim).child(`${s.what} · through ${s.via === "gh" ? "gh" : `a Claude account's ${s.name} connector`}`)))
        .when(Boolean(action), (el) => el.child(action)))
      .when(Boolean(needRow), (el) => el.child(needRow))
      .children(accountsRows);
  });

  return v_flex().flex_1().min_h(0).gap(10)
    .child(panes)
    .child(head)
    .when(Boolean(askList), (el) => el.child(askList))
    .when(Boolean(dlg.connError), (el) => el.child(line("conn-error", dlg.connError, "blocked")))
    .when(Boolean(dlg.connSaid) && !dlg.connError, (el) => el.child(line("conn-said", dlg.connSaid, "muted")))
    .child(v_flex().id("conn-list").flex_grow_0().flex_shrink_1().min_h(0).overflow_y_scrollbar().rounded(10).border_1().border_color(t.border).bg(t.background)
      .children(rows.map((r, i) => r.when(i > 0, (el) => el.border_t_1().border_color(t.border)))))
    .child(div().flex_none().text_size(12).text_color(t.dim)
      .child(`Accounts added here are ${wsName}'s only. Always-on agents pick one by name in Setup; adding one never starts a watch.`));
}

// Connectors > Usage: this month per service, then the newest rows. Words only, never a payload.
function usageView(dlg, t, { line, agentsHere, stop, lit }) {
  const u = dlg.usage;
  if (!u) return line("conn-usage-loading", "Reading usage…");
  // Scheduled rows name an agent and a source by id: their names from the always-on projection.
  const agents = new Map((agentsHere?.agents ?? []).map((a) => [a.id, a]));
  const named = (r) => (r.kind !== "scheduled" ? r : { ...r, agentName: agents.get(r.agent)?.name ?? r.agent, sourceTitle: (agents.get(r.agent)?.sources ?? []).find((s) => s.id === r.source)?.title ?? r.source });
  // Render only reads what wssettings' loadUsage worked out when the file was read (usageDigest): the month's summary, the day
  // the records start (the 1st or later: "This month" says from when) and the newest rows of each list. Never the thousands of rows.
  const sum = u.sum;
  const since = u.from == null ? null : `${new Date(u.from).getDate()} ${MONTHS[new Date(u.from).getMonth()]}`;
  const n = (x, one, many) => `${x} ${x === 1 ? one : many}`;
  // Services used this month, a row each; the others in one line.
  const used = SERVICES.filter((s) => { const o = sum[s.id]; return o.quiet.n + o.data.n + o.stopped.n + o.allowed.n + o.other.n > 0; });
  const idle = SERVICES.filter((s) => !used.includes(s)).map((s) => s.name);
  // Per service: scheduled checks with nothing new and with new data apart (their read runs and model, and what the newest
  // measured one used), then lookups. GitHub reads through gh: calls, no model. What Claude didn't report is "unknown".
  const svcRows = used.map((s) => {
    const o = sum[s.id];
    const gh = s.via === "gh";
    const last = (b) => (b.last ? `${b.last.model}, the latest used ${b.last.use}` : "unknown: not measured yet");
    const bucket = (b, what) => (gh ? `${what}: ${n(b.n, "check", "checks")} · ${n(b.calls, "GitHub call", "GitHub calls")} through gh, no model`
      : `${what}: ${n(b.n, "check", "checks")} · ${n(b.runs, "read run", "read runs")} on ${last(b)}`);
    const lines = [];
    if (o.quiet.n) lines.push(["quiet", bucket(o.quiet, "Nothing new")]);
    if (o.data.n) lines.push(["data", bucket(o.data, "With new data")]);
    if (o.stopped.n) lines.push(["stopped", gh ? `Stopped: ${n(o.stopped.n, "check", "checks")}` : `Stopped: ${n(o.stopped.n, "check", "checks")} · ${n(o.stopped.runs, "read run", "read runs")}`]);
    const lk = [o.allowed.n ? `${o.allowed.n} allowed · ${gh ? n(o.allowed.calls, "GitHub call", "GitHub calls") : `${n(o.allowed.runs, "read run", "read runs")}${o.allowed.last ? ` on ${o.allowed.last.model}` : ""}`}` : null,
      o.other.n ? `${o.other.n} not allowed · ${gh ? "no read" : n(o.other.content, "read run", "read runs")}` : null].filter(Boolean);
    if (lk.length) lines.push(["lookups", `Lookups: ${lk.join("; ")}`]);
    return h_flex().id(`conn-usum-${s.id}`).px(12).py(6).gap(12).items_start().border_t_1().border_color(t.border)
      .child(div().w(120).flex_none().text_size(12.5).font_medium().text_color(t.foreground).child(s.name))
      .child(v_flex().flex_1().min_w(0)
        .children(lines.map(([k, w]) => div().id(`conn-usum-${s.id}-${k}`).text_size(12).text_color(t.muted).child(w))));
  });
  const kind = dlg.usageKind ?? "all";
  const chip = (id, label) => {
    const sid = `conn-ukind-${id}`, act = (cx) => { dlg.usageKind = id; cx.notify(); };
    stop(sid, act);
    return h_flex().id(sid).h(24).px(10).items_center().rounded(6).border_1().border_color(lit(sid) ? t.accent : "#00000000").cursor_pointer().text_size(12)
      .bg(kind === id ? t.selected : t.background).text_color(kind === id ? t.foreground : t.muted).on_click((_e, cx) => { dlg.focus = sid; act(cx); }).child(label);
  };
  const list = u.lists[kind] ?? u.lists.all, total = u.counts[kind] ?? u.counts.all;
  const shown = list.map(named);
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
    .child(v_flex().id("conn-usum").rounded(10).border_1().border_color(t.border).bg(t.background).flex_grow_0().flex_shrink_1().min_h(80).overflow_y_scrollbar()
      .child(div().id("conn-usum-title").px(12).py(8).text_size(12.5).font_semibold().text_color(t.foreground)
        .when(since !== null, (el) => el.tooltip(`The first record kept here is from ${since}: nothing was written before it, or ~/.herdr/connectors/<workspace>/usage.jsonl dropped its oldest lines.`))
        .child(since === null ? "This month" : `This month from ${since}`))
      .children(svcRows)
      .when(idle.length > 0, (el) => el.child(div().id("conn-usum-idle").px(12).py(6).border_t_1().border_color(t.border).text_size(12).text_color(t.dim)
        .child(`Nothing yet: ${idle.join(", ")}`))))
    .child(div().id("conn-unote").flex_none().text_size(11.5).text_color(t.dim).child("Read runs count against their Claude account's plan; share of the plan: unknown (Claude reports tokens and list price, not plan share). GitHub reads are gh calls, no model. An agent's own claude.ai connectors aren't listed here."))
    .child(h_flex().gap(6).flex_none().child(chip("all", "All")).child(chip("lookups", "Lookups")).child(chip("scheduled", "Scheduled reads")))
    .child(v_flex().id("conn-ulist").flex_grow_0().flex_shrink_1().min_h(0).overflow_y_scrollbar().rounded(10).border_1().border_color(t.border).bg(t.background)
      .children(rows.length ? rows : [div().id("conn-uempty").px(12).py(10).text_size(12.5).text_color(t.muted).child("Nothing recorded yet.")]))
    .when(total > USAGE_SHOWN, (el) => el.child(div().id("conn-ulist-more").flex_none().text_size(11.5).text_color(t.dim).child(`${total - USAGE_SHOWN} older rows aren't shown here; they're in ~/.herdr/connectors/<workspace>/usage.jsonl.`)));
}
