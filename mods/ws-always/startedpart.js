// The line under the table of what it costs: the agents its presses on Start began this month, apart from the sum, and a press
// that opens them in History. Which they are is in its costs.json (costfacts.js); what they cost History works out from its own
// transcripts and rates (ws-history's scan.js --costs), asked when Setup comes up and when there's another one, never on a timer
// and never while drawing. Until it answers the line says so, and the last answer stays while it's asked again.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, setShared, home, appHome, readTextFile, run } from "herdr";
import { costsPath, parseCosts, startedCosts, startedWords, startedName } from "./costfacts.js";
import { node } from "./runnode.js";

const HISTORY = "workspaces.history.open"; // ws-history has its shape

export class StartedPart {
  constructor(page) { this.page = page; this.whose = null; this.sig = null; this.turn = 0; this.got = null; this.keys = []; }

  tick(a, cx) {
    const h = this.page.host, s = a && h.showing() && h.isAssistant(a) && this.page.view(a) === "setup" ? a.cost?.started : null;
    if (!s?.n) { this.sig = null; return; }
    const month = a.cost.day.slice(0, 7), whose = `${a.ws}/${a.id}/${a.gen}/${month}`, sig = `${whose}/${s.n}/${s.known}`;
    if (sig === this.sig) return;
    if (whose !== this.whose) { this.got = null; this.keys = []; }
    this.whose = whose; this.sig = sig;
    const turn = ++this.turn;
    cx.spawn(async (cx) => {
      let got;
      try {
        const file = parseCosts(await readTextFile(costsPath(home(), a)))?.file, list = file?.gen === a.gen ? file.started[month] ?? [] : [];
        if (turn !== this.turn) return;
        this.keys = [...new Set(list.map((x) => x.conv).filter(Boolean))];
        got = await this.price(list, this.keys);
      } catch { got = { why: "What they cost couldn't be read just now." }; }
      if (turn !== this.turn) return;
      this.got = got;
      cx.notify();
    });
  }
  async price(list, keys) {
    if (!keys.length) return startedCosts(list, {});
    const r = await node([`${appHome()}/mods/ws-history/scan.js`, "--costs", ...keys.flatMap((k) => ["--only", k])]);
    if (r.code !== 0) return { why: r.code === 127 ? "History needs Node 20.6 or newer to say what they cost." : "History couldn't say what they cost." };
    return startedCosts(list, JSON.parse(r.stdout).costs);
  }

  // null: there's no such line.
  draw(t, a, { link }) {
    const w = this.page.host.isAssistant(a) ? startedWords(a.cost, this.whose?.startsWith(`${a.ws}/${a.id}/${a.gen}/${a.cost.day.slice(0, 7)}`) ? this.got : null) : null;
    if (!w) return null;
    const history = w.open && this.keys.length > 0 && shared("workspaces.settings")?.features?.history !== false;
    return h_flex().id("cost-started").mt(8).mb(12).py(10).gap(14).flex_wrap().items_center().border_t(1).border_b(1).border_color(t.border).text_size(13)
      .child(v_flex().flex_1().min_w(200).child(div().id("cost-started-name").font_medium().child(w.name)).child(div().id("cost-started-sub").text_size(12).text_color(t.muted).child(w.sub)))
      .child(div().id("cost-started-sum").flex_none().when(!this.got, (el) => el.text_color(t.muted)).child(w.sum))
      .when(history, (el) => el.child(link("cost-started-open", "Open History", () => this.open(a))));
  }
  // In the workspace this window shows: its History lists them wherever they ran.
  open(a) {
    setShared(HISTORY, { ws: shared("workspaces.active") ?? null, conversations: this.keys, name: startedName(a.name, a.cost.day), at: Date.now() });
    run("ws-switcher.history", {});
  }
}
