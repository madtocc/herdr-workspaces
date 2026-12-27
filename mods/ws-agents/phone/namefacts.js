// A name a person gave a session on a phone, as its terminal's labels carry it, and nowhere else what's in them. No
// imports, so the mods in Herdr's window, the worker and a test can all read them.
//
//   ws.name      the name, as cleaned; none: the name was taken away
//   ws.name.at   the number of that giving: 16 hex digits
//   ws.name.in   the ws.name.at that the window has put on its tab or pane. Written by the window, and for a terminal of
//                the bottom panel, where the label is the name, by whoever gives it
//   ws.name.off  with no name: what's taken away, "pane" (the pane's name), "tab" (the tab's) or "both" (a second one
//                asked before the window took the first). Settled by what the phone showed when it asked
//
// Any program on this Mac can write a label, so a name read from one is cleaned again. It lives with the phones' files because
// every updater of the phone's copy takes that whole folder, also one from before there were names.

export const NAME = "ws.name", AT = "ws.name.at", IN = "ws.name.in", OFF = "ws.name.off", PANEL = "ws.drawer.name";
export const LONGEST = 80; // of a name, in code points, after cleaning

export const lengthOf = (text) => [...String(text)].length;

// One line of what can be seen: line breaks, tabs and runs of blanks become one blank, and control signs and signs nobody
// sees go. U+200C and U+200D stay between two other signs, so joined emoji and Persian stay whole.
export function cleaned(text) {
  const tidy = (s) => s.replace(/ +/g, " ").trim();
  const seen = tidy(String(text ?? "").replace(/[\t\n\v\f\r\u0085\p{Zs}\p{Zl}\p{Zp}]+/gu, " ").replace(/(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Cs}]/gu, ""));
  return tidy(seen.replace(/[\u200c\u200d]+/g, (run, i, all) => ((all[i - 1] ?? " ") === " " || (all[i + run.length] ?? " ") === " " ? "" : run[0])));
}

const labelled = (text) => cleaned([...cleaned(text)].slice(0, LONGEST).join(""));
const givingOf = (labels) => (typeof labels?.[AT] === "string" && /^[0-9a-f]{16}$/.test(labels[AT]) ? labels[AT] : null);

// Whether a phone has named this session, also when the name was taken away since.
export const phoneNamed = (labels) => givingOf(labels) !== null;

// What the window still has to put on the session's tab or pane: { at, name } (name "": take it away, and then off says
// whose, when that was settled), else null.
export function asked(labels) {
  const at = givingOf(labels);
  if (!at || labels[IN] === at) return null;
  const name = labelled(labels[NAME] ?? ""), off = labels[OFF];
  return { at, name, ...(!name && (off === "pane" || off === "tab" || off === "both") && { off }) };
}

// The name that counts for a session that a phone named once, or null for none. pane: its pane's own name; tab: its tab's;
// panes: how many its tab holds, none or 0 for a session without a pane. Once the window has a phone's name on its tab or
// pane, what stands there counts, so a name given or taken away on the Mac later is the phone's too: the pane's name, else
// the tab's, however many panes that holds, so a split takes no name away. While one is being taken away, what's going
// doesn't count any more, and what stays does at once.
export function givenOf(labels, { pane = null, tab = null, panes = 0 } = {}) {
  if (!givingOf(labels)) return null;
  const given = labelled(labels[NAME] ?? "") || null, ask = asked(labels);
  if (ask) {
    if (given || !panes) return given;
    const goes = (what) => ask.off === what || ask.off === "both";
    return (!goes("pane") && pane) || (!goes("tab") && tab) || null;
  }
  if (labels["ws.drawer"]) return labels[PANEL] || null;
  return panes ? pane || tab || null : given;
}

// What a phone takes away when it empties the field: the name it shows, and no other. by: where that one comes from
// (sessions.js record()): "given" (a name a phone gave, or the one that counts since), "tab" (its tab's, for one no phone
// named), else nothing that can be taken. Answers as ws.name.off says it, "" where only the labels have the name, and null
// for nothing: then nothing is written.
export function goesOf(labels, by, { pane = null, tab = null, panes = 0 } = {}) {
  if (by === "tab") return panes && tab ? "tab" : null;
  if (by !== "given") return null;
  if (!panes) return "";
  const ask = asked(labels);
  if (ask?.name) return pane || panes > 1 ? "pane" : "tab"; // one that's on its way: from where it would have gone
  const going = ask?.off, shown = pane && going !== "pane" && going !== "both" ? "pane" : "tab";
  return going && going !== shown ? "both" : shown;
}

// What Rename in the window runs to put an asked name on a session's pane or tab, as [command, args]: it names the pane
// where its tab holds others or the pane has a name, else the tab (ws-agents menufacts.js paneRenames()). No name takes
// away what off says (asked()), and nothing where it says nothing. pane: panes()' entry; panes: how many its tab holds.
export function renames(name, pane, panes, off) {
  const tab = ["tab.rename", { id: pane.tab, name }], own = ["pane.rename", { pane: pane.pane, name }];
  if (name) return [panes > 1 || pane.name ? own : tab];
  return [...(pane.name && (off === "pane" || off === "both") ? [own] : []), ...(off === "tab" || off === "both" ? [tab] : [])];
}
