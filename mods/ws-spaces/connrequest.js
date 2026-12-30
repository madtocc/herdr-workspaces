// An agent's one-time lookup, waiting for the person (this mod as a dialog, props { connectorRequest: { ws, id } }):
// opened from its toast (ws-switcher "show/connector/<ws>/<id>") or Workspace settings > Connectors' Waiting for you.
// It's the only place a request is answered. It shows who asks (the agent and its terminal) from which workspace and
// what; the person picks one of that workspace's verified accounts of the service (none picked to start with), which
// the switcher checks and searches by name for the asked resource (names only); then the exact resource, the range,
// the limit (lower it here), the read (its runs on Haiku through that Claude account and the only tools they may call,
// or GitHub's GET calls through gh) and what reaches the agent. Allow once reads once; Deny, closing
// it (Esc, ×: dismissed) and "Ask for a narrower request" read nothing. Answers go to the switcher's connector store
// (shared "workspaces.connectors.ask"), which is the only one that runs anything.
// Keys: Tab and Shift-Tab walk ×, the accounts, − and + and the buttons; Space or Enter presses the lit one. Nothing is
// lit when it opens and a click lights nothing, so a stray Enter never allows a read.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, shared, setShared, props, closeOverlay } from "herdr";
import { STORE_KEY, ASK_KEY, ANSWER_KEY, LOOKUPS, LOOKUP_BYTES, serviceOf, identityLabel, askWords, lookupRun, viaLabel, dayStart } from "./connfacts.js";

const rid = () => Math.random().toString(36).slice(2, 12).padEnd(8, "0");
const hhmm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (s) => { const t = dayStart(s); if (t == null) return s; const d = new Date(t); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };

export class RequestDialog {
  constructor(cx) {
    const p = props()?.connectorRequest ?? {};
    this.ws = String(p.ws ?? "");
    this.id = String(p.id ?? "");
    this.waiting = null;   // { id, action } the ask on its way
    this.picked = null;    // the account picked here
    this.limit = null;     // the limit, lowered here
    this.error = null;
    this.focus = null;     // the lit control (Tab's walk)
    this.handle = cx.focus_handle();
    this.handle.focus();
  }
  req() { return (shared(STORE_KEY)?.ws?.[this.ws]?.requests ?? []).find((x) => x.id === this.id) ?? null; }
  ask(fields, cx) {
    const id = `${Date.now().toString(36)}-${rid()}`;
    const q = shared(ASK_KEY);
    setShared(ASK_KEY, [...(Array.isArray(q) ? q : []), { id, at: Date.now(), ws: this.ws, request: this.id, who: this.req()?.who ?? null, ...fields }]);
    this.waiting = { id, action: fields.action, decision: fields.decision ?? null };
    this.error = null;
    cx?.notify();
  }
  // The answer to the last ask, once (then forgotten here).
  took() {
    const w = this.waiting;
    if (!w) return;
    const a = (shared(ANSWER_KEY) ?? {})[w.id];
    if (!a) return;
    this.waiting = null;
    if (!a.ok && a.error) this.error = a.error;
    if (w.action === "lookup-answer" && w.decision !== "allow" && a.ok) this.closing = true;
  }
  pick(c, cx) {
    if (this.waiting) return;
    this.picked = c.id;
    this.ask({ action: "lookup-preview", connection: c.id }, cx);
  }
  // Esc, ×: a request still waiting is dismissed (nothing read), then it closes.
  close(cx) {
    const r = this.req();
    if (r?.state === "pending" && this.waiting?.action !== "lookup-answer") this.ask({ action: "lookup-answer", decision: "dismiss" }, cx);
    closeOverlay(props()?.overlay);
  }

  render(cx) {
    const t = theme();
    this.took();
    if (this.closing) { this.closing = false; closeOverlay(props()?.overlay); }
    const r = this.req();
    const store = shared(STORE_KEY);
    const wsName = (shared("workspaces.defs") ?? []).find((d) => d.id === this.ws)?.name ?? this.ws;
    // What Tab walks, in drawn order (build them in it): { id, act }.
    const stops = [];
    const stop = (id, act) => { stops.push({ id, act }); return id; };
    const lit = (id) => this.focus === id;
    const keys = (e, cx) => {
      if (e.key === "tab" && stops.length) {
        const at = stops.findIndex((s) => s.id === this.focus), by = e.modifiers?.shift ? -1 : 1;
        this.focus = stops[at < 0 ? (by < 0 ? stops.length - 1 : 0) : (at + by + stops.length) % stops.length].id;
        cx.stop_propagation(); cx.notify();
      } else if ((e.key === "space" || e.key === "enter") && !e.is_held) {
        const s = stops.find((x) => x.id === this.focus);
        if (s) { s.act(cx); cx.stop_propagation(); }
      }
    };
    // minW: a button whose label changes while it works keeps its width (as wide from the start as the longer label).
    const button = (id, label, act, { primary = false, danger = false, off = false, minW = 0 } = {}) => {
      if (!off) stop(id, act);
      return h_flex().id(id).h(32).px(14).gap(6).flex_none().items_center().justify_center().rounded(8).border_1()
        .when(minW > 0, (el) => el.min_w(minW))
        .border_color(lit(id) ? t.accent : danger ? t.blocked : primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
        .text_color(primary ? t.solid_foreground : danger ? t.blocked : t.foreground).text_size(12.5).font_medium()
        .when(off, (el) => el.opacity(0.45))
        .when(!off, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => act(cx)))
        .child(label);
    };
    const row = (id, k, v, tone = "foreground") => h_flex().id(id).px(12).py(9).gap(12).items_start().border_t_1().border_color(t.border)
      .child(div().w(128).flex_none().text_size(12.5).text_color(t.muted).child(k))
      .child(typeof v === "string" ? div().flex_1().min_w(0).text_size(12.5).text_color(t[tone] ?? t.foreground).child(v) : div().flex_1().min_w(0).child(v));
    const svc = serviceOf(r?.service)?.name ?? r?.service ?? "";
    const who = r ? (r.who ?? r.agent) : "An agent";
    const title = h_flex().px(20).pt(16).pb(10).gap(10).items_center().flex_none()
      .child(svg("mods/workspace-chrome/layers.svg").size(18).flex_none().text_color(t.muted))
      .child(div().id("rq-title").flex_1().min_w(0).truncate().text_size(15).font_semibold().text_color(t.foreground).child(r ? `${who} wants to read ${svc} once` : "Connector request"))
      .child(h_flex().id(stop("rq-x", (cx) => this.close(cx))).size(28).flex_none().items_center().justify_center().rounded(6).cursor_pointer().text_color(t.muted)
        .when(lit("rq-x"), (el) => el.border_1().border_color(t.accent))
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(r?.state === "pending" ? "Dismiss: nothing is read" : "Close")
        .on_click((_e, cx) => this.close(cx)).child(svg("mods/workspace-chrome/x.svg").size(14)));
    const frame = (body, foot) => v_flex().id("rq").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_size(13)
      .on_action("overlay.close", (_e, cx) => { cx.stop_propagation(); this.close(cx); }).on_action("tab.close", (_e, cx) => this.close(cx))
      .on_key_down(keys)
      .child(title).child(v_flex().flex_1().min_h(0).px(20).pb(6).gap(10).overflow_y_scrollbar().child(body))
      .child(h_flex().px(20).py(14).gap(8).flex_none().items_center().border_t_1().border_color(t.border).children(foot));

    if (!r) {
      return frame(div().id("rq-gone").pt(20).text_size(12.5).text_color(t.muted).child(store ? "This request isn't waiting any more. Nothing was read." : "Reading requests…"),
        [div().flex_1(), button("rq-close", "Close", () => closeOverlay(props()?.overlay), { primary: true })]);
    }
    const L = LOOKUPS[r.service];
    // The terminal's own workspace (its pane's space), when it isn't the one the folder it asked from names: nothing of this
    // workspace's is read for it, so the account rows and Allow once are off.
    const away = r.state === "pending" ? r.elsewhere ?? null : null;
    const sub = div().id("rq-who").text_size(12).text_color(t.muted)
      .child(`${r.agent}${r.who ? ` in ${r.who}` : ""} · terminal ${r.terminal} · ${away ? (away.id === null ? `in no workspace's space (asked from ${wsName}'s folder)` : `${away.name} workspace (asked from ${wsName}'s folder)`) : `${wsName} workspace`} · asked ${hhmm(r.at)}${r.state === "pending" ? ` · ${Math.max(0, Math.ceil((r.expiresAt - Date.now()) / 60e3))} min left` : ""}`);

    // Ended (answered here or elsewhere, expired, closed): what came of it, and Close.
    if (r.state !== "pending") {
      const words = {
        reading: `Allowed once. Reading ${askWords(r, { limit: r.approvedLimit ?? r.limit, resource: r.resource?.name })} from ${r.account}…`,
        done: `Allowed once: ${r.results ?? 0} ${(r.results ?? 0) === 1 ? "result" : "results"} went to ${who}${r.more ? " (more exist; another request is needed for them)" : ""}.`,
        denied: "Denied. Nothing was read.", dismissed: "Dismissed. Nothing was read.", expired: "Expired before anyone answered. Nothing was read.",
        closed: "The agent that asked went away. Nothing was read or delivered.", refused: r.why ?? "Refused. Nothing was read.", failed: `Didn't complete: ${r.why ?? "the read failed"}. Nothing was delivered.`,
      }[r.state] ?? r.state, whole = r.byPhone ? `${words} Answered on a phone.` : words;
      return frame(v_flex().gap(10).child(sub).child(div().id("rq-ended").text_size(13).text_color(r.state === "failed" ? t.blocked : t.foreground).child(whole))
        .child(div().text_size(12).text_color(t.dim).child("Every request is listed in Workspace settings > Connectors > Usage.")),
      [div().flex_1(), button("rq-close", "Close", () => closeOverlay(props()?.overlay), { primary: true })]);
    }

    const conns = (store?.ws?.[this.ws]?.connections ?? []).filter((c) => c.service === r.service).sort((a, b) => a.name.localeCompare(b.name));
    const picked = this.picked ?? r.connection ?? null;
    const previewing = this.waiting?.action === "lookup-preview";
    const deciding = this.waiting?.action === "lookup-answer";
    const accounts = v_flex().id("rq-accounts").gap(2).flex_1().min_w(0)
      .children(conns.length ? conns.map((c, i) => {
        const on = picked === c.id, ok = c.status === "connected", id = `rq-acc-${i}`, open = ok && !this.waiting && !away;
        if (open) stop(id, (cx) => this.pick(c, cx));
        return h_flex().id(id).h(30).px(8).gap(8).items_center().rounded(6).border_1().border_color(lit(id) ? t.accent : "#00000000").bg(on ? t.selected : t.background)
          .when(open, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.pick(c, cx)))
          .when(!ok, (el) => el.opacity(0.55))
          .child(h_flex().size(14).flex_none().items_center().justify_center().rounded_full().border_1().border_color(on ? t.accent : t.input)
            .when(on, (el) => el.child(div().size(6).rounded_full().bg(t.accent))))
          .child(div().flex_none().text_size(12.5).font_medium().text_color(t.foreground).child(c.name))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(ok ? identityLabel(c) : "Needs attention: check it in Connectors"));
      }) : [div().id("rq-none").text_size(12.5).text_color(t.blocked).child(`No ${svc} account is added in ${wsName}. Deny, or add one in Workspace settings > Connectors and ask the agent again.`)]);
    const ready = Boolean(picked && r.connection === picked && r.resource && !r.resolveError && !previewing && !away);
    // An account without a resource or a reason: its check was cut off, or another window's is still going.
    const unfinished = Boolean(picked && r.connection === picked && !r.resource && !r.resolveError);
    const resource = !picked ?div().id("rq-res").text_size(12.5).text_color(t.dim).child(`Pick the account first: Herdr then finds "${r.in}" in it by name (names only, nothing inside is read).`)
      : previewing || r.connection !== picked || (unfinished && deciding) ? div().id("rq-res").text_size(12.5).text_color(t.muted).child(`Checking the account and finding "${r.in}"…`)
        : r.resolveError ? div().id("rq-res").text_size(12.5).text_color(t.blocked).child(r.resolveError)
          : unfinished ? div().id("rq-res").text_size(12.5).text_color(t.blocked).child(`The check of ${r.account ?? "this account"} didn't finish, so "${r.in}" isn't found yet. Pick the account again to repeat it.`)
          : div().id("rq-res").text_size(12.5).text_color(t.foreground).child(`${r.resource.name} in ${r.account}`);
    const limit = Math.min(this.limit ?? r.limit, r.limit);
    const step = (id, label, to, off) => {
      const act = (cx) => { this.limit = to; cx.notify(); };
      if (!off) stop(id, act);
      return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(6).border_1().border_color(lit(id) ? t.accent : t.input).bg(t.raised)
        .text_size(13).text_color(t.foreground).when(off, (el) => el.opacity(0.4)).when(!off, (el) => el.cursor_pointer().on_click((_e, cx) => act(cx))).child(label);
    };
    const limitRow = h_flex().gap(8).items_center().flex_1()
      .child(step("rq-less", "−", limit - 1, limit <= 1 || deciding))
      .child(div().id("rq-limit").w(24).text_center().text_size(13).font_medium().text_color(t.foreground).child(String(limit)))
      .child(step("rq-more", "+", limit + 1, limit >= r.limit || deciding))
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.muted).child(`at most ${limit} ${limit === 1 ? "item" : "items"} and ${LOOKUP_BYTES / 1024} KiB; more needs another request`));
    // How Allow once reads, through the account picked (its Claude account and model, or gh), and what finding the
    // resource by name took (Setup's lists: names only).
    const pickedConn = conns.find((c) => c.id === picked) ?? null;
    const run = lookupRun(r.service, limit, pickedConn ? viaLabel(pickedConn.via, store?.accounts ?? null) : null);
    const nu = r.nameUse ?? { runs: 0, calls: 0 };
    const found = r.service === "github" ? (nu.calls ? ` Finding it by name took ${nu.calls} GitHub ${nu.calls === 1 ? "call" : "calls"}.` : "")
      : nu.runs ? ` Finding it by name took ${nu.runs} read ${nu.runs === 1 ? "run" : "runs"} (names only).` : "";
    const body = v_flex().gap(10)
      .child(sub)
      .when(Boolean(away), (el) => el.child(div().id("rq-elsewhere").text_size(12.5).text_color(t.blocked)
        .child(away.id === null ? `Terminal ${r.terminal} isn't in any workspace's space, so Herdr can't tell which workspace it belongs to: Herdr reads none of ${wsName}'s accounts for it. Deny it.`
          : `Terminal ${r.terminal} is in the ${away.name} workspace, not ${wsName}: Herdr reads none of ${wsName}'s accounts for it. Deny it.`)))
      .child(v_flex().id("rq-card").rounded(10).border_1().border_color(t.border).bg(t.background)
        .child(h_flex().px(12).py(9).gap(12).items_start()
          .child(div().w(128).flex_none().text_size(12.5).text_color(t.muted).child("It asks for"))
          .child(div().id("rq-what").flex_1().min_w(0).text_size(12.5).text_color(t.foreground).child(askWords(r, { limit }))))
        .child(row("rq-acc-row", "Account", accounts))
        .child(row("rq-res-row", L.what[0].toUpperCase() + L.what.slice(1), resource))
        .when(Boolean(L.range), (el) => el.child(row("rq-range", "Dates", `${day(r.from)} to ${day(r.to)}, in this Mac's days`)))
        .child(row("rq-limit-row", "Result limit", limitRow))
        .child(row("rq-calls", "The read", `${run.words}${found}`))
        .child(row("rq-reaches", "Reaches the agent", L.reaches)))
      .child(div().id("rq-note").text_size(12).text_color(t.dim).child(`Only this read, once, for this terminal. It starts no watch, changes nothing in ${svc}, and the agent can't pick another account or page on without asking again.`))
      .when(Boolean(this.error), (el) => el.child(div().id("rq-error").text_size(12.5).text_color(t.blocked).child(this.error)));
    const ambiguous = Boolean(r.resolveError && /narrower/.test(r.resolveError));
    return frame(body, [
      button("rq-deny", "Deny", (cx) => this.ask({ action: "lookup-answer", decision: "deny" }, cx), { off: deciding }),
      div().flex_1(),
      ...(ambiguous ? [button("rq-narrow", "Ask for a narrower request", (cx) => this.ask({ action: "lookup-answer", decision: "narrow" }, cx), { off: deciding })] : []),
      button("rq-allow", deciding && this.waiting?.decision === "allow" ? "Reading…" : "Allow once", (cx) => this.ask({ action: "lookup-answer", decision: "allow", limit, shown: r.shown ?? null }, cx), { primary: true, off: !ready || deciding, minW: 104 }),
    ]);
  }
}
