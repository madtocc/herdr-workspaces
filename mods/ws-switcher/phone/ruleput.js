// One rule set into the text of a workspace's instructions or of the Herdr guide, and nothing else in it moved: no line
// end made another, no blank line taken away. Where it goes is the Mac's own Add rule's word (appendRule in
// rulesfacts.js): it's asked on a copy, with a mark in the rule's place, and the rule is put there in the text as it is.

import { appendRule, openFence } from "../rulesfacts.js";
export { sentenceOk as ruleOk } from "../changefacts.js"; // null, "text" or "long"

// The copy: every line stays a line, blank or not as it was. What agents never get, front matter and comments, is made of
// x's, because a "## Rules" in there is no place for a rule. A lone CR ends no line on a phone.
const hide = (s) => s.replace(/\S/g, "x");
const copyOf = (text) => text.replace(/\r\n/g, "\n").replace(/[\r\uFEFF]/g, " ")
  .replace(/[ \t#]{100,}/g, (m) => m.slice(0, 100)) // looking for a heading in thousands of them takes the Mac's rule minutes
  .replace(/^---[ \t]*\n(?:[^\n]*\n)*?---[ \t]*(?:\n|$)/, hide)
  .replace(/<!--[\s\S]*?(?:-->|$)/g, hide);

// raw: the file's text whole, with its mark and its line ends, "" for none. rule: a sentence that ruleOk let through.
export function putRule(raw, rule) {
  const from = raw.startsWith("\uFEFF") ? 1 : 0, body = raw.slice(from);
  let mark = "herdr-rule-goes-here";
  while (body.includes(mark)) mark += "-";
  const lines = appendRule(copyOf(body), mark).split("\n"), k = lines.indexOf(`- ${mark}`);
  const apart = k > 0 && lines[k - 1] === ""; // a blank line before it; appendRule joins it to a list
  const last = k - (apart ? 2 : 1);           // the line it stands behind, -1 when there are only blank ones
  const ends = [...body.matchAll(/\r?\n/g)];
  const item = [`- ${rule}`], fence = openFence([rule]);
  if (fence) item.push(`  ${fence.ch.repeat(fence.len)}`); // or later rules would land inside it
  const e = last < 0 ? ends.at(-1) : ends[last], whole = !body || body.endsWith("\n");
  // Behind a line without an end, at the end of the file: it gets one, and the rule has none then.
  if (last < 0 ? !whole : !e) {
    const eol = body.endsWith("\r") ? "\r\n" : ends.at(-1)?.[0] ?? "\n"; // a CR and a LF would become one line end
    return raw + eol + (apart ? eol : "") + item.join(eol);
  }
  const eol = e?.[0] ?? "\n", at = from + (last < 0 ? body.length : e.index + eol.length);
  return raw.slice(0, at) + (apart ? eol : "") + item.join(eol) + eol + raw.slice(at);
}
