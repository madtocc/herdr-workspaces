// What an agent's own records say about it: the model, how full its context is, how
// often it was compacted and what it cost. No imports, so `node` can test it
// directly; stats.js does the reading. The plans' usage is ws-status's (usagefacts.js).
//
// Sources, per agent:
//   Claude Code  what it hands its status line (kept by herdr-ws-statusline in
//                ~/.herdr/agents/<core>/<terminal>.json) and its transcript
//                (~/.claude/projects/<folder>/<session>.jsonl), found through
//                ~/.claude/sessions/<pid>.json for a Claude started without the launcher.
//   Antigravity  its transcript (~/.gemini/antigravity-cli/brain/<id>/.system_generated/
//                logs/transcript.jsonl), found through the launcher's restart note
//                (~/.herdr/resume/<core>/<terminal>.session), read on as Claude's is; its
//                title from annotations/<id>.pbtxt, else its first prompt (agyTitle()).
//   Pi           what the launcher's extension (ws-switcher/pi/herdr-stats.ts) keeps in
//                the same place, from Pi's own numbers (getContextUsage(), its entries).
//   Codex        its rollout file (~/.codex/sessions/…), for a phone (ws-switcher/phone/numread.js).

// "claude-fable-5-2" -> "Fable 5.2", "claude-sonnet-4-5-20250929[1m]" -> "Sonnet 4.5".
// Anything else is shown as it is.
export function modelName(id) {
  const s = String(id ?? "").replace(/\[.*\]$/, "");
  const m = s.match(/^claude-([a-z]+)((?:-\d+)+?)(?:-\d{8})?$/);
  if (!m) return s;
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2].slice(1).split("-").join(".")}`;
}

// 38546 -> "39k", 1000000 -> "1M", 1250000 -> "1.3M".
export function tokens(n) {
  if (n == null || !Number.isFinite(n)) return "";
  if (n >= 1e6) return `${(n / 1e6).toFixed(n % 1e6 === 0 ? 0 : 1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(Math.round(n));
}

// The tokens an API reply's usage says were in its context (what was sent, cached or not).
export function inContext(u) {
  if (!u) return null;
  const n = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  return n > 0 ? n : null;
}

const time = (s) => { const t = Date.parse(s ?? ""); return Number.isFinite(t) ? t : null; };

// A transcript's new lines, read on from where the last read stopped. `state` is what
// the last read kept ({ n, last, reply }), `text` the complete lines after it.
//   n       how many times it was compacted
//   last    the newest compaction: { trigger: "auto" | "manual", pre, post, at }
//   reply   the newest reply of the main conversation: { model, used, at }
// Sub-agents' replies (isSidechain) and Claude Code's own stand-ins (model
// "<synthetic>") don't count. A compaction after the newest reply sets what's in
// the context to what the compaction kept.
export function claudeScan(text, state = {}) {
  const out = { n: state.n ?? 0, last: state.last ?? null, reply: state.reply ?? null };
  for (const line of String(text).split("\n")) {
    if (line.includes('"compact_boundary"')) {
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (o.subtype !== "compact_boundary") continue;
      const m = o.compactMetadata ?? {};
      out.n += 1;
      out.last = { trigger: m.trigger ?? null, pre: m.preTokens ?? null, post: m.postTokens ?? null, at: time(o.timestamp) };
    } else if (line.includes('"assistant"') && line.includes('"usage"')) {
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (o.type !== "assistant" || o.isSidechain) continue;
      const model = o.message?.model;
      const used = inContext(o.message?.usage);
      if (!model || model === "<synthetic>" || used == null) continue;
      out.reply = { model, used, at: time(o.timestamp) };
    }
  }
  return out;
}

// What Claude handed its status line (the file herdr-ws-statusline keeps), as facts.
// The context: what's in it, the window's size and how full that is; null before the
// first reply, and again right after a compaction until the next one.
export function claudeStatus(file) {
  const s = file?.status;
  if (!s || typeof s !== "object") return null;
  const cw = s.context_window ?? {};
  const used = inContext(cw.current_usage) ?? (cw.total_input_tokens > 0 ? cw.total_input_tokens : null);
  return {
    at: Number(file.at) * 1000 || null,
    session: s.session_id ?? null,
    transcript: s.transcript_path ?? null,
    model: s.model?.id ?? null,
    name: s.model?.display_name ?? null,
    effort: s.effort?.level ?? null,
    used,
    size: cw.context_window_size ?? null,
    pct: used == null ? null : (cw.used_percentage ?? null),
    cost: s.cost?.total_cost_usd ?? null,
    lines: s.cost ? { added: s.cost.total_lines_added ?? 0, removed: s.cost.total_lines_removed ?? 0 } : null,
  };
}

// One agent's facts from its status line (when it's this session's) and its transcript.
// `sizes`: each model's context window as status lines reported it, for a session
// without one of its own (a Claude started before, or without, the launcher).
export function claudeFacts(status, scan, sizes = {}) {
  const st = status ?? {};
  const reply = scan?.reply ?? null;
  const last = scan?.last ?? null;
  // Compacted after the newest reply: what's in the context is what the compaction kept.
  const compactedSince = last?.at && (!reply?.at || last.at > reply.at);
  let used = st.used ?? null;
  if (used == null || (compactedSince && st.at && last.at > st.at)) used = compactedSince ? last.post : reply?.used ?? null;
  const model = st.model ?? reply?.model ?? null;
  const size = st.size ?? (model ? sizes[model] : null) ?? null;
  const pct = used != null && size ? Math.round((used / size) * 100) : null;
  return {
    app: "claude",
    model,
    name: st.name ?? (model ? modelName(model) : null),
    effort: st.effort ?? null,
    used,
    size,
    pct: st.pct != null && st.used === used ? Math.round(st.pct) : pct,
    compactions: scan?.n ?? 0,
    compacted: last,
    cost: st.cost ?? null,
    lines: st.lines ?? null,
    at: Math.max(st.at ?? 0, reply?.at ?? 0, last?.at ?? 0) || null,
  };
}


// What Pi's extension kept (herdr-stats.ts), as facts. Its thinking level stands in
// for Claude's effort; its compactions say how big the context was, not what was kept.
export function piFacts(file) {
  const s = file?.status;
  if (!s || typeof s !== "object") return null;
  const c = s.context ?? {};
  const k = s.compacted;
  return {
    app: "pi",
    model: s.model?.id ?? null,
    name: s.model?.name ?? s.model?.id ?? null,
    provider: s.model?.provider ?? null,
    effort: s.thinking && s.thinking !== "off" ? s.thinking : null,
    used: c.tokens ?? null,
    size: c.window ?? null,
    pct: c.percent != null ? Math.round(c.percent) : c.tokens != null && c.window ? Math.round((c.tokens / c.window) * 100) : null,
    compactions: s.compactions ?? 0,
    compacted: k ? { trigger: k.reason === "manual" ? "manual" : k.reason ? "auto" : null, pre: k.before ?? null, post: null, at: k.at ?? null } : null,
    cost: s.cost > 0 ? s.cost : null,
    lines: null,
    at: Number(file.at) * 1000 || null,
  };
}

// Antigravity's model ids carry the effort: "gemini-4-neon-high" -> "Gemini 4 Neon",
// "high"; "claude-opus-5-5-medium" -> "Opus 5.5", "medium".
export function agyModel(id) {
  const m = String(id ?? "").match(/^(.*?)(?:-(minimal|low|medium|high|xhigh|max))?$/);
  const base = m?.[1] ?? "";
  const name = base.startsWith("claude-") ? modelName(base)
    : base.split("-").map((w) => (/^(gpt|oss)$/.test(w) ? w.toUpperCase() : /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
  return { name: name || null, effort: m?.[2] ?? null };
}

// An Antigravity transcript's new lines, as claudeScan() reads Claude's: its replies
// (PLANNER_RESPONSE: the model, and what was sent, cached or not) and its
// checkpoints (CHECKPOINT: the earlier conversation cut and summed up, its compaction).
// Also the first thing asked (`first`, agyPrompt()), for the conversation's title until
// Antigravity names it (agyTitle()).
export function agyScan(text, state = {}) {
  const out = { n: state.n ?? 0, last: state.last ?? null, reply: state.reply ?? null, first: state.first ?? null };
  for (const line of String(text).split("\n")) {
    const asked = !out.first && line.includes('"USER_INPUT"');
    if (!asked && !line.includes('"CHECKPOINT"') && !line.includes('"PLANNER_RESPONSE"')) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.type === "USER_INPUT") {
      if (asked && o.source === "USER_EXPLICIT") out.first = agyPrompt(o.content);
    } else if (o.type === "CHECKPOINT") {
      out.n += 1;
      out.last = { trigger: "auto", pre: out.reply?.used ?? null, post: null, at: time(o.created_at) };
    } else if (o.type === "PLANNER_RESPONSE" && o.model) {
      const used = (Number(o.input_tokens) || 0) + (Number(o.cache_read_tokens) || 0);
      if (used > 0) out.reply = { model: o.model, used, at: time(o.created_at) };
    }
  }
  return out;
}

// One Antigravity conversation's facts. Its window's size isn't recorded anywhere,
// so it says what's in the context, not how full that is.
export function agyFacts(scan) {
  const reply = scan?.reply ?? null;
  const last = scan?.last ?? null;
  const { name, effort } = agyModel(reply?.model);
  const compactedSince = last?.at && (!reply?.at || last.at > reply.at);
  return {
    app: "agy",
    model: reply?.model ?? null,
    name,
    effort,
    used: compactedSince ? null : reply?.used ?? null,
    size: null,
    pct: null,
    compactions: scan?.n ?? 0,
    compacted: last,
    cost: null,
    lines: null,
    at: Math.max(reply?.at ?? 0, last?.at ?? 0) || null,
  };
}

// A Codex rollout file's new lines, as claudeScan() reads Claude's: the model and effort of the newest turn
// (turn_context), and the newest count of what's in its context with the window's size (token_count). A
// compaction doesn't say what it kept, so after one nothing is known until the next count.
export function codexScan(text, state = {}) {
  const out = { model: state.model ?? null, effort: state.effort ?? null, count: state.count ?? null };
  for (const line of String(text).split("\n")) {
    if (!line.includes('"turn_context"') && !line.includes('"token_count"') && !/"(?:compacted|context_compacted|ContextCompaction)"/.test(line)) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const p = o?.payload ?? {};
    if (o?.type === "turn_context") {
      if (p.model) { out.model = String(p.model); out.effort = typeof p.effort === "string" ? p.effort : null; }
    } else if (o?.type === "compacted" || (o?.type === "event_msg" && (p.type === "context_compacted" || p.item?.type === "ContextCompaction"))) out.count = null;
    else if (o?.type === "event_msg" && p.type === "token_count" && p.info) {
      const used = Number(p.info.last_token_usage?.total_tokens), size = Number(p.info.model_context_window);
      if (used > 0) out.count = { used, size: size > 0 ? size : null, at: time(o.timestamp) };
    }
  }
  return out;
}

// One Codex conversation's facts.
export function codexFacts(scan) {
  const { model = null, effort = null, count = null } = scan ?? {};
  return {
    app: "codex",
    model,
    name: model ? modelName(model) : null,
    effort,
    used: count?.used ?? null,
    size: count?.size ?? null,
    pct: count?.size ? Math.round((count.used / count.size) * 100) : null,
    at: count?.at ?? null,
  };
}


// Whether a terminal's Antigravity note is its running process's, from that process's
// `ps -o lstart=,args=` line (LC_ALL=C): the note was written since the process started
// (one that ended in that terminal leaves its note behind, and there's no hook at its
// end), or the process was started with that conversation (a restart's --conversation
// <id>, whose note stays as it was). ps gives whole seconds, never later than the start.
export function agyOwns(psLine, notedAt, id) {
  const m = /^\s*(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.*)$/.exec(String(psLine ?? ""));
  if (!m || !id) return false;
  const started = Date.parse(m[1]);
  if (started > 0 && notedAt >= started) return true;
  const args = ` ${m[2].trim()} `;
  return args.includes(` --conversation ${id} `) || args.includes(` --conversation=${id} `);
}

// The Wipe dialog's facts line for Claude and Pi, from what was read for the agent:
// "Opus 4.5, high effort · Context: 92k of 200k tokens"; "" when nothing was read.
export function wipeLine(s) {
  if (!s) return "";
  const parts = [];
  const model = s.name ?? s.model;
  if (model) parts.push(`${model}${s.effort ? `, ${s.effort} ${s.app === "pi" ? "thinking" : "effort"}` : ""}`);
  if (s.used != null) parts.push(`Context: ${tokens(s.used)}${s.size ? ` of ${tokens(s.size)} tokens` : " tokens"}`);
  return parts.join(" · ");
}


// --- Antigravity conversation titles (the Agents rows and the tab bar) ---
// Antigravity names a conversation you talk to a moment after its first prompt, in
// annotations/<id>.pbtxt (protobuf text: `title:"Fix The Login Page"`; the same title its
// conversation_summaries table holds, without needing sqlite). Until then, and for one it
// never names, the first thing asked stands in. stats.js prints them as `titles`
// ({ address: title }); main.js publishes them (shared "workspaces.agents.titles") and the
// rows and tabs show them (tabfacts.js withConversation()).

// The string after `title:` in a .pbtxt, its escapes undone (\" \\ \n, and \NNN or \xNN bytes,
// which make UTF-8 together). Null when there's none, or when it isn't text.
export function pbtxtTitle(text) {
  try { return pbtxtString(text); } catch { return null; }
}
function pbtxtString(text) {
  const m = /(?:^|[\s{,;])title\s*:\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)')/.exec(String(text ?? ""));
  if (!m) return null;
  const raw = m[1] ?? m[2] ?? "";
  const SIMPLE = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v" };
  // Built as percent-encoded UTF-8, so escaped bytes and plain characters decode together.
  let enc = "";
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    // A character outside the BMP (an emoji written raw) is two code units: taken whole.
    if (c !== "\\") { const cp = raw.codePointAt(i); enc += encodeURIComponent(String.fromCodePoint(cp)); if (cp > 0xffff) i++; continue; }
    const e = raw[++i] ?? "";
    let o, x, u;
    if ((o = /^[0-7]{1,3}/.exec(raw.slice(i)))) { enc += `%${(parseInt(o[0], 8) & 255).toString(16).padStart(2, "0")}`; i += o[0].length - 1; }
    else if (e === "x" && (x = /^[0-9a-fA-F]{1,2}/.exec(raw.slice(i + 1)))) { enc += `%${x[0].padStart(2, "0")}`; i += x[0].length; }
    else if ((e === "u" || e === "U") && (u = (e === "u" ? /^[0-9a-fA-F]{4}/ : /^[0-9a-fA-F]{8}/).exec(raw.slice(i + 1)))) {
      try { enc += encodeURIComponent(String.fromCodePoint(parseInt(u[0], 16))); } catch { /* not a character */ }
      i += u[0].length;
    } else enc += encodeURIComponent(SIMPLE[e] ?? e);
  }
  try { return decodeURIComponent(enc); } catch { return null; }
}

// What was asked, out of an Antigravity prompt's content: the text inside <USER_REQUEST>
// (what follows it is Antigravity's own: the time, open files). Without one, the content less
// Antigravity's <UPPER_CASE>…</UPPER_CASE> blocks. Null for what hc types in (a report,
// <hc …>), and for nothing.
export function agyPrompt(content) {
  const s = String(content ?? "");
  const m = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/.exec(s);
  const text = (m ? m[1] : s.replace(/<([A-Z][A-Z0-9_]*)>[\s\S]*?<\/\1>/g, " ")).trim();
  if (!text || /^<hc[\s>]/.test(text)) return null;
  return titleLine(text) || null;
}

// Tags a title never shows: Antigravity's own (<USER_REQUEST>, </ADDITIONAL_METADATA>) and
// HTML's common ones, bare or with name="value" attributes. Anything else in angle brackets is
// left as it was written ("a<b and c>d", "the <Button> layout").
const HTML_TAGS = "a|abbr|b|blockquote|br|button|code|dd|del|details|div|dl|dt|em|form|h[1-6]|hr|i|img|input|kbd|label|li|ol|p|pre|s|section|small|span|strong|sub|summary|sup|table|tbody|td|th|thead|tr|u|ul";
const TAGS = new RegExp(`<\\/?[A-Z][A-Z0-9_]*>|<\\/?(?:${HTML_TAGS})(?:\\s+[\\w:-]+=(?:"[^"<>]*"|'[^'<>]*'|[^\\s"'<>]+))*\\s*\\/?>`, "g");

// One line for a title: tags and markdown marks out (headings, bullets, **bold**, `code`),
// whitespace folded, cut at a word to `max` characters (code points: an emoji isn't split)
// with an ellipsis. "" when nothing's left.
export function titleLine(text, max = 120) {
  const s = String(text ?? "")
    .replace(TAGS, " ")
    .replace(/^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s+/gm, "")
    .replace(/\*\*(\S(?:[^*]*?\S)?)\*\*/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  const cut = chars.slice(0, max - 1).join("");
  const at = cut.lastIndexOf(" ");
  return `${(at > cut.length * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:!?-]+$/, "")}…`;
}

// A conversation's title: Antigravity's (its annotation file's text), else the first thing
// asked (agyScan()'s `first`). Null when neither says anything.
export function agyTitle(annotation, first) {
  return titleLine(pbtxtTitle(annotation)) || titleLine(first) || null;
}

// The antigravity-cli folders a terminal's conversation may be in, from the launcher's note
// (its second line, the transcript Antigravity named): the home's own first, then the
// account's (~/.herdr/accounts/agy/<n>/home/.gemini/antigravity-cli) when the note is
// under one. An account shares brain/, annotations/ and the database with the home by link
// (ws-switcher/accounts/facts.js AGYCLI_SHARED); one made before a folder was shared has
// its own. Anything else in the note is ignored.
export function agyDirs(noted, home, id) {
  const main = `${home}/.gemini/antigravity-cli`;
  const out = [main];
  const n = String(noted ?? "");
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`^(${esc(home)}/\\.herdr/accounts/agy/[A-Za-z0-9_-][A-Za-z0-9._-]*/home/\\.gemini/antigravity-cli)/brain/${esc(String(id ?? ""))}/`).exec(n);
  if (id && m && !n.includes("/../") && m[1] !== main) out.push(m[1]);
  return out;
}

// The shared titles after a read: all of them after a read of every agent (`addresses`
// null), else the others kept and these agents' replaced.
export function mergeTitles(prev, next, addresses = null) {
  const clean = (o) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([k, v]) => k && typeof v === "string" && v));
  if (!addresses) return clean(next);
  const out = clean(prev);
  for (const a of addresses) delete out[a];
  return { ...out, ...clean(next) };
}

// Whether two titles maps say the same (so the shared key is only written on a change:
// every write redraws every mod).
export function sameTitles(a, b) {
  const x = a && typeof a === "object" ? a : {};
  const y = b && typeof b === "object" ? b : {};
  const kx = Object.keys(x);
  return kx.length === Object.keys(y).length && kx.every((k) => Object.prototype.hasOwnProperty.call(y, k) && x[k] === y[k]);
}
