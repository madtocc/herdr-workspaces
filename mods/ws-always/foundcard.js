// What was looked up for a task, on its card (taskpage.js): the question as it was asked, to the web or in a project's files, what was
// found with a link for each page it rests on, and what was read. Or why it waits for the person's Start, with the question it
// would ask. What it found is other people's text: it's drawn as plain words, and only an address that was really read is a link.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { lookKey, lookSays, LOOK_LOCAL, agoWords } from "./assistfacts.js";

const base = (p) => String(p ?? "").split("/").filter(Boolean).pop() ?? "";
const whose = (n) => (n ? `${n}${/s$/i.test(n) ? "'" : "'s"} files` : "a project's files");
const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
// "github.com/acme/store": an address as a link says it, cut in the middle so its site is always there.
const address = (u) => { const s = u.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, ""); return s.length > 60 ? `${s.slice(0, 40)}…${s.slice(-19)}` : s; };

// What a card says of a task's look, or null: { head, question, why, claims, files, read, local, earlier }.
//   head: who was asked, and that nothing else was told. why: why it waits, or that nothing came of it.
//   earlier: the same, of what was found for a message before this one.
export function foundView(r, body) {
  const l = body?.look, key = lookKey(r), now = r.look && r.look.key === key ? r.look : null, own = l?.claims?.length ? l : l?.earlier?.claims?.length ? l.earlier : null;
  const part = (x, how, why = null) => {
    const files = x.needs === "files", when = how === "asked" && x.doneAt ? ` ${agoWords(x.doneAt)}` : "";
    const head = x.needs === "both" ? "What it would look up" : files ? `What it${{ asked: " looked for", asks: "'s looking for", would: " would look for" }[how]} in ${whose(base(x.project))}${when}, without the web`
      : `What it${{ asked: " asked", asks: "'s asking", would: " would ask" }[how]} the web${when}, and nothing else`;
    return { head, question: x.question ?? "", why, files, claims: x.claims ?? [], read: x.read ?? [], local: Boolean(x.local), earlier: null };
  };
  const found = own ? part(own, "asked") : null, with0 = (p) => ({ ...p, earlier: found && own !== l ? found : null });
  // With an agent on it, or once it's done, what was found is still worth reading; why nothing was isn't.
  if (r.run || r.state === "done") return found;
  if (r.state === "looking") return l?.question ? with0(part({ ...l, claims: [], read: [] }, "asks")) : null;
  const limit = r.state === "suggested" && r.kind === "lookup" ? { off: "Do research is off in Setup, so this waits for your Start.", limit: "It goes on by itself tomorrow, or once you raise the limit in Setup. Start puts an agent on it now." }[r.why] : null;
  if (l?.question && l.key === now?.key) {
    if (now.to === "wait") return with0(part(l, l.doneAt ? "asked" : "would", `${lookSays(l.waits ?? { why: now.why })} It waits for your Start.`.trim()));
    if (now.to === "over" && now.why) return with0(part(l, "asked", lookSays({ why: now.why })));
    if (now.to === "web" || now.to === "files") return with0(part(l, "would", limit ?? "It hasn't been looked up yet."));
  }
  if (found) return found;
  const why = limit ?? (now?.to === "over" && now.why ? lookSays({ why: now.why }) : "");
  return why ? { head: "", question: "", why, files: false, claims: [], read: [], local: false, earlier: null } : null;
}

export class FoundCard {
  constructor(page) { this.page = page; this.pages = false; }
  clear() { this.pages = false; }
  // "3 pages it read", which shows them. Beside the card's buttons when something was found, else under why.
  link(ui, f) {
    return f?.read.length ? ui.link("task-read", `${count(f.read.length, f.files ? "file" : "page")} it read`, (cx) => { this.pages = !this.pages; cx.notify(); }) : null;
  }
  list(t, ui, f) {
    if (!this.pages || !f?.read.length) return [];
    return [v_flex().id("task-read-list").mt(8).gap(4).children(f.read.map((x, i) => h_flex().child(this.one(t, ui, `task-read-${i}`, x, f.files))))];
  }
  one(t, ui, id, x, files) { return files ? div().id(id).text_size(12.5).text_color(t.muted).child(x) : ui.link(id, address(x), (cx) => cx.open_url(x)); }
  part(t, ui, f, id) {
    const out = [];
    if (f.head) out.push(div().id(`${id}-head`).mb(5).text_size(12).text_color(t.muted).child(f.head));
    if (f.question) out.push(div().id(`${id}-question`).mb(10).pl(11).border_l(2).border_color(t.input).child(f.question));
    f.claims.forEach((c, i) => out.push(v_flex().id(`${id}-claim-${i}`).mb(9).gap(2).child(div().child(c.text))
      .child(h_flex().gap(12).flex_wrap().children((c.links ?? c.files ?? []).map((x, k) => this.one(t, ui, `${id}-claim-${i}-${k}`, x, !c.links))))));
    if (f.why) out.push(div().id(`${id}-why`).mb(f.local ? 4 : 10).child(f.why));
    if (f.local) out.push(div().id(`${id}-local`).mb(10).text_size(12.5).text_color(t.working).child(LOOK_LOCAL));
    return out;
  }
  // foot: the card's buttons take the pages' link.
  draw(t, ui, f, foot) {
    if (!f) return [];
    const link = foot ? null : this.link(ui, f);
    return [v_flex().id("task-look").mb(4).children([...this.part(t, ui, f, "task-look"), ...(link ? [h_flex().mb(10).child(link)] : []), ...(foot ? [] : this.list(t, ui, f)),
      ...(f.earlier ? [div().id("task-look-before").mt(6).mb(8).text_size(12.5).text_color(t.muted).child("Found for a message before this one:"), ...this.part(t, ui, f.earlier, "task-look-earlier")] : [])])];
  }
}
