// The shell scripts mods run ("sh -c …"), acted out on the run's files in memory (files.mjs): a small POSIX sh and the
// everyday tools. Nothing is started. A script it can't read is answered as unanswered, never guessed at.
export class Unknown extends Error {}
class Exit extends Error { constructor(code) { super("exit"); this.code = code; } }
class Return extends Error { constructor(code) { super("return"); this.code = code; } }
class Loop extends Error { constructor(what, n) { super(what); this.what = what; this.n = n; } }

// --- reading ------------------------------------------------------------------------------------------------------
const OPS = ["&&", "||", ";;", "<<-", "<<", ">>", ">&", "<&", ">|", ";", "&", "|", "(", ")", "<", ">", "\n"];
// Tokens: { op } or { word: parts, raw }. A part: { t: text, q } | { v: name, op, arg, q } | { c: script, q } | { m: expression, q }.
function lex(src) {
  const out = [], docs = [];
  let i = 0;
  const upTo = (open, close) => { // the text to the matching close, quotes and nesting minded; i is after the open
    let depth = 1, s = "";
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "\\") { s += c + (src[++i] ?? ""); continue; }
      if (c === "'") { const e = src.indexOf("'", i + 1); s += src.slice(i, e + 1); i = e; continue; }
      if (c === open) depth++; else if (c === close && !--depth) { i++; return s; }
      s += c;
    }
    throw new Unknown(`no closing ${close}`);
  };
  const dollar = (q) => {
    const n = src[i + 1];
    if (n === "(" && src[i + 2] === "(") { i += 3; const s = upTo("(", ")"); if (src[i] !== ")") throw new Unknown("$((…))"); i++; return { m: s, q }; }
    if (n === "(") { i += 2; return { c: upTo("(", ")"), q }; }
    if (n === "{") {
      i += 2;
      const s = upTo("{", "}"), m = /^(#)?([A-Za-z_]\w*|[0-9@*#?$!-])(?:(:?[-=+?]|##?|%%?)([\s\S]*))?$/.exec(s);
      if (!m) throw new Unknown(`\${${s}}`);
      return { v: m[2], op: m[1] ? "len" : m[3] ?? null, arg: m[3] ? wordOf(m[4], true) : null, q };
    }
    const m = /^([A-Za-z_]\w*|[0-9@*#?$!-])/.exec(src.slice(i + 1));
    if (!m) { i++; return { t: "$", q: true }; }
    i += 1 + m[1].length;
    return { v: m[1], op: null, q };
  };
  const word = (stop) => {
    const parts = [];
    const text = (t, q) => { const l = parts.at(-1); if (l && l.t !== undefined && l.q === q) l.t += t; else parts.push({ t, q }); };
    for (; i < src.length;) {
      const c = src[i];
      if (stop(c)) break;
      if (c === "\\") { if (src[i + 1] !== "\n") text(src[i + 1] ?? "", true); i += 2; } else if (c === "'") { const e = src.indexOf("'", i + 1); if (e < 0) throw new Unknown("no closing '"); text(src.slice(i + 1, e), true); i = e + 1; } else if (c === '"') {
        i++;
        text("", true);
        while (src[i] !== '"') {
          if (i >= src.length) throw new Unknown('no closing "');
          if (src[i] === "\\" && /["\\$`\n]/.test(src[i + 1] ?? "")) { if (src[i + 1] !== "\n") text(src[i + 1], true); i += 2; } else if (src[i] === "$") parts.push(dollar(true));
          else if (src[i] === "`") { i++; parts.push({ c: upTo("\0", "`"), q: true }); } else text(src[i++], true);
        }
        i++;
      } else if (c === "$") parts.push(dollar(false)); else if (c === "`") { i++; parts.push({ c: upTo("\0", "`"), q: false }); } else { text(c, false); i++; }
    }
    return parts;
  };
  const wordOf = (s) => { const keep = [src, i]; src = s; i = 0; const w = word(() => false); [src, i] = keep; return w; };
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || (c === "\\" && src[i + 1] === "\n")) { i += c === "\\" ? 2 : 1; continue; }
    if (c === "#") { while (i < src.length && src[i] !== "\n") i++; continue; }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) {
      i += op.length;
      out.push({ op });
      if (op === "\n") for (const d of docs.splice(0)) { const lines = []; for (;;) { const e = src.indexOf("\n", i), l = src.slice(i, e < 0 ? src.length : e); i = e < 0 ? src.length : e + 1; if ((d.tabs ? l.replace(/^\t+/, "") : l) === d.end || i >= src.length) break; lines.push(d.tabs ? l.replace(/^\t+/, "") : l); } const text = lines.map((l) => `${l}\n`).join(""); d.token.word = d.quoted ? [{ t: text, q: true }] : wordOf(text.replace(/"/g, '\\"')).map((p) => ({ ...p, q: true })); }
      continue;
    }
    const from = i, parts = word((ch) => " \t\n;&|()<>".includes(ch)), token = { word: parts, raw: src.slice(from, i) };
    const before = out.at(-1)?.op;
    if (before === "<<" || before === "<<-") docs.push({ end: parts.map((p) => p.t).join(""), quoted: /["'\\]/.test(token.raw), tabs: before === "<<-", token });
    out.push(token);
  }
  return out;
}
function parse(src) {
  const t = lex(src);
  let i = 0;
  const op = (o) => t[i]?.op === o, kw = (w) => t[i]?.raw === w;
  const blank = () => { while (op("\n") || op(";")) i++; };
  const need = (w) => { if (!kw(w)) throw new Unknown(`no "${w}" where it's due`); i++; };
  const list = (...ends) => {
    const out = [];
    for (;;) {
      blank();
      if (i >= t.length || ends.some((e) => (e === ")" || e === ";;" ? op(e) : kw(e)))) return { seq: out };
      let left = pipe();
      while (op("&&") || op("||")) { const and = t[i++].op === "&&"; while (op("\n")) i++; left = { and, left, right: pipe() }; }
      out.push(left);
      if (op("&")) i++;
      else if (i < t.length && !op(";") && !op("\n") && !op(")") && !op(";;")) throw new Unknown(`"${t[i].raw ?? t[i].op}" where a command ends`);
    }
  };
  const pipe = () => {
    let not = false;
    while (kw("!")) { i++; not = !not; }
    const cmds = [command()];
    while (op("|")) { i++; while (op("\n")) i++; cmds.push(command()); }
    const p = cmds.length > 1 ? { pipe: cmds } : cmds[0];
    return not ? { not: p } : p;
  };
  const redirs = () => {
    const out = [];
    for (;;) {
      let fd = null;
      if (/^\d$/.test(t[i]?.raw ?? "") && ["<", ">", ">>", ">&", "<&", ">|"].includes(t[i + 1]?.op)) fd = Number(t[i++].raw);
      if (!["<", ">", ">>", ">&", "<&", "<<", "<<-", ">|"].includes(t[i]?.op)) return out;
      const o = t[i++].op;
      if (!t[i]?.word) throw new Unknown(`nothing after ${o}`);
      out.push({ fd: fd ?? (o[0] === "<" ? 0 : 1), op: o, to: t[i++].word });
    }
  };
  const compound = () => {
    if (op("(")) { i++; const body = list(")"); i++; return { sub: body }; }
    if (kw("{")) { i++; const body = list("}"); need("}"); return { group: body }; }
    if (kw("if")) {
      i++;
      const arms = [];
      let other = null;
      for (;;) { const c = list("then"); need("then"); arms.push([c, list("elif", "else", "fi")]); if (kw("elif")) { i++; continue; } if (kw("else")) { i++; other = list("fi"); } need("fi"); return { arms, other }; }
    }
    if (kw("while") || kw("until")) { const until = t[i++].raw === "until", c = list("do"); need("do"); const body = list("done"); need("done"); return { while: c, until, body }; }
    if (kw("for")) {
      i++;
      const name = t[i++].raw;
      let words = null;
      while (op("\n")) i++;
      if (kw("in")) { i++; words = []; while (t[i]?.word) words.push(t[i++].word); }
      blank(); need("do");
      const body = list("done"); need("done");
      return { for: name, words, body };
    }
    if (kw("case")) {
      i++;
      const word = t[i++].word, arms = [];
      while (op("\n")) i++;
      need("in"); blank();
      while (!kw("esac")) {
        if (op("(")) i++;
        const pats = [t[i++].word];
        while (op("|")) { i++; pats.push(t[i++].word); }
        if (!op(")")) throw new Unknown("case");
        i++;
        arms.push([pats, list(";;", "esac")]);
        if (op(";;")) i++;
        blank();
      }
      i++;
      return { case: word, arms };
    }
    return null;
  };
  const command = () => {
    const c = compound();
    if (c) { const r = redirs(); return r.length ? { ...c, redirs: r } : c; }
    if (t[i]?.word && t[i + 1]?.op === "(" && t[i + 2]?.op === ")") { const name = t[i].raw; i += 3; while (op("\n")) i++; const body = compound(); if (!body) throw new Unknown("function"); return { fn: name, body }; }
    const sets = [], words = [], rs = [];
    for (;;) {
      rs.push(...redirs());
      const w = t[i];
      if (!w?.word) break;
      const m = !words.length && /^([A-Za-z_]\w*)=/.exec(w.word[0]?.t !== undefined && !w.word[0].q ? w.word[0].t : "");
      if (m) sets.push([m[1], [{ ...w.word[0], t: w.word[0].t.slice(m[0].length) }, ...w.word.slice(1)]]); else words.push(w.word);
      i++;
    }
    if (!sets.length && !words.length && !rs.length) throw new Unknown(`"${t[i]?.raw ?? t[i]?.op ?? "the end"}" where a command is due`);
    return { sets, words, redirs: rs };
  };
  const all = list();
  if (i < t.length) throw new Unknown(`"${t[i].raw ?? t[i].op}"`);
  return all;
}

// --- doing --------------------------------------------------------------------------------------------------------
const WILD = /[*?]|\[.+\]/;
const globRe = (parts) => new RegExp(`^${parts.map((p) => (p.q ? p.t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : p.t.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, "[\\s\\S]*").replace(/\?/g, "[\\s\\S]").replace(/\[(?![^\]]+\])/g, "\\[").replace(/\[!/g, "[^"))).join("")}$`);
const parsed = new Map();
export function sh(host, script, argv, { cwd, input = "", env = {}, program }) {
  const files = host.files, vars = { HOME: host.home, PATH: "/usr/bin:/bin", SHELL: "/bin/zsh", USER: "sam", ...env }, fns = {};
  let args = argv.slice(), dir = cwd, status = 0, steps = 0, wrote = false, unanswered = null;
  const abs = (p) => (p.startsWith("/") ? p : `${dir}/${p}`);
  const io = (stdin) => ({ in: stdin, out: "", err: "" });

  const value = (name) => (name === "@" || name === "*" ? args.join(" ") : name === "#" ? String(args.length) : name === "?" ? String(status) : name === "$" ? "4242" : name === "!" || name === "-" ? "" : /^\d+$/.test(name) ? (name === "0" ? "sh" : args[name - 1]) : vars[name]);
  const math = (s) => { const e = s.replace(/\$?\{?([A-Za-z_]\w*|\$?\d*#?)\}?/g, (m, n) => (/^\d+$/.test(m) ? m : m === "" ? "" : String(Number(value(n.replace(/^\$/, "")) || 0)))); if (!/^[\d\s+\-*/%()<>=!&|?:]*$/.test(e)) throw new Unknown(`$((${s}))`); return String(calc(e)); };
  // A word's parts as [{ t, q }], each parameter and command put in.
  const fill = (parts, o) => parts.flatMap((p) => {
    if (p.t !== undefined) return [p];
    if (p.m !== undefined) return [{ t: math(p.m), q: p.q }];
    if (p.c !== undefined) { const inner = io(""); const keep = [dir, { ...vars }, args]; try { status = run(tree(p.c), inner); } catch (e) { if (!(e instanceof Exit)) throw e; status = e.code; } dir = keep[0]; for (const k of Object.keys(vars)) delete vars[k]; Object.assign(vars, keep[1]); args = keep[2]; o.err += inner.err; return [{ t: inner.out.replace(/\n+$/, ""), q: p.q, cut: !p.q }]; }
    if (p.v === "@" && p.q && !p.op) return args.length ? args.flatMap((a, i) => (i ? [{ brk: true }, { t: a, q: true }] : [{ t: a, q: true }])) : [{ none: true }];
    const v = value(p.v), empty = v === undefined || (p.op?.[0] === ":" && v === ""), arg = () => fill(p.arg, o).map((x) => x.t ?? "").join("");
    const t = { "-": () => (empty ? arg() : v), "+": () => (empty ? "" : arg()), "=": () => (empty ? (vars[p.v] = arg()) : v), "?": () => { if (empty) throw new Exit(1); return v; } }[p.op?.replace(":", "")];
    let r = v ?? "";
    if (p.op === "len") r = String(p.v === "@" || p.v === "#" ? args.length : r.length);
    else if (t) r = t() ?? "";
    else if (p.op) {
      const re = globRe(fill(p.arg, o).map((x) => ({ t: x.t ?? "", q: x.q }))).source.slice(1, -1), long = p.op.length === 2;
      const at = p.op[0] === "#" ? Array.from({ length: r.length + 1 }, (_, n) => n) : Array.from({ length: r.length + 1 }, (_, n) => r.length - n);
      const hit = (long ? at.reverse() : at).find((n) => new RegExp(`^(?:${re})$`).test(p.op[0] === "#" ? r.slice(0, n) : r.slice(n)));
      if (hit !== undefined) r = p.op[0] === "#" ? r.slice(hit) : r.slice(0, hit);
    }
    return [{ t: r, q: p.q, cut: !p.q }];
  });
  const text = (parts, o) => fill(parts, o).map((p) => p.t ?? "").join("").replace(/^~(?=\/|$)/, () => (parts[0]?.q ? "~" : host.home));
  // A word as the arguments it makes: split where it isn't quoted, then its globs.
  const spread = (parts, o) => {
    const ws = [[]];
    let some = false;
    const all = fill(parts, o), bare = all.some((p) => p.none); // "$@" with no arguments is no word at all, not an empty one
    for (const p of all) {
      if (p.none) continue;
      if (p.brk) { ws.push([]); continue; }
      if (p.q && !(bare && p.t === "")) some = true;
      if (!p.cut) { ws.at(-1).push(p); if (p.t !== "") some = true; continue; }
      const bits = p.t.split(/[ \t\n]+/);
      bits.forEach((b, i) => { if (i && (ws.at(-1).length || i > 1)) ws.push([]); if (b) { ws.at(-1).push({ t: b, q: false }); some = true; } });
    }
    if (!some) return [];
    return ws.filter((w) => w.length).flatMap((w) => {
      let s = w.map((p) => p.t).join("");
      if (!w[0].q && /^~(\/|$)/.test(s)) s = host.home + s.slice(1);
      return w.some((p) => !p.q && WILD.test(p.t)) ? glob(w) ?? [s] : [s];
    });
  };
  const glob = (w) => {
    const segs = [[]];
    for (const p of w) p.t.split("/").forEach((s, i) => { if (i) segs.push([]); if (s) segs.at(-1).push({ t: s, q: p.q }); });
    const root = segs[0].length === 0;
    let at = [root ? "" : null];
    const slash = segs.length > 1 && !segs.at(-1).length;
    for (const [n, s] of segs.entries()) {
      if (!s.length) continue;
      const last = n === segs.length - 1 || (slash && n === segs.length - 2), wild = s.some((p) => !p.q && WILD.test(p.t)), name = s.map((p) => p.t).join("");
      at = at.flatMap((d) => {
        const to = (x) => (d === null ? x : `${d}/${x}`);
        if (!wild) return files.has(abs(to(name))) || !last ? [to(name)] : [];
        return (files.list(abs(d === null ? "." : d || "/")) ?? []).filter((x) => globRe(s).test(x) && (x[0] !== "." || name[0] === ".")).map(to).filter((x) => (last && !slash) || files.isDir(abs(x)));
      });
    }
    return at.length ? at.map((x) => (slash ? `${x}/` : x)) : null;
  };

  const tree = (s) => { if (!parsed.has(s)) parsed.set(s, parse(s)); return parsed.get(s); };
  const redirect = (rs, o, body) => {
    const inner = io(o.in), targets = { 1: "out", 2: "err" };
    const sink = { out: null, err: null };
    let swap = false, errToOut = false;
    for (const r of rs) {
      const to = text(r.to, o);
      if (r.op === "<") { const f = to === "/dev/null" ? "" : files.read(abs(to)); if (f === null) { o.err += `sh: ${to}: No such file or directory\n`; return 1; } inner.in = f; } else if (r.op.startsWith("<<")) inner.in = to;
      else if (r.op === ">&") { if (r.fd === 2 && to === "1") { errToOut = true; sink.err = sink.out; } else if (r.fd === 1 && to === "2") swap = true; else if (to !== "-") sink[targets[r.fd]] = { path: to }; } else if (r.fd === 1 || r.fd === 2) {
        if (to !== "/dev/null") { const p = abs(to); if (!files.isDir(p.slice(0, p.lastIndexOf("/")) || "/")) { o.err += `sh: ${to}: No such file or directory\n`; return 1; } if (r.op !== ">>" || !files.has(p)) files.write(p, ""); wrote = true; }
        sink[targets[r.fd]] = { path: to };
      }
    }
    // (exec, exit or return in there ends it by throwing: what was printed until then still goes where it goes.)
    let code, ended = null;
    try { code = body(inner); } catch (e) { if (!(e instanceof Exit || e instanceof Return || e instanceof Loop)) throw e; ended = e; }
    const put = (s, k) => { if (s) { if (sink[k].path !== "/dev/null") files.write(abs(sink[k].path), (files.read(abs(sink[k].path)) ?? "") + s); return true; } return false; };
    if (sink.out) put(inner.out, "out"); else if (swap) o.err += inner.out; else o.out += inner.out;
    if (sink.err) put(inner.err, "err"); else if (errToOut) o.out += inner.err; else o.err += inner.err;
    if (ended) throw ended;
    return code;
  };
  const run = (n, o) => {
    if (++steps > 200000) throw new Unknown("a script that doesn't end");
    if (n.redirs?.length && !n.words) return redirect(n.redirs, o, (x) => run({ ...n, redirs: null }, x));
    if (n.seq) { let c = 0; for (const x of n.seq) c = status = run(x, o); return c; }
    if (n.left) { const c = status = run(n.left, o); return (c === 0) === n.and ? run(n.right, o) : c; }
    if (n.not) return run(n.not, o) === 0 ? 1 : 0;
    if (n.pipe) { let input = o.in, c = 0; for (const [i, x] of n.pipe.entries()) { const p = io(input); try { c = run({ sub: x }, p); } catch (e) { if (!(e instanceof Exit)) throw e; c = e.code; } o.err += p.err; input = p.out; if (i === n.pipe.length - 1) o.out += p.out; } return c; }
    if (n.group) return run(n.group, o);
    if (n.sub) { const keep = [dir, { ...vars }, args]; let c; try { c = run(n.sub, o); } catch (e) { if (!(e instanceof Exit)) throw e; c = e.code; } dir = keep[0]; for (const k of Object.keys(vars)) delete vars[k]; Object.assign(vars, keep[1]); args = keep[2]; return c; }
    if (n.arms && n.case === undefined) { for (const [c, body] of n.arms) if (run(c, o) === 0) return run(body, o); return n.other ? run(n.other, o) : 0; }
    if (n.case !== undefined) { const w = text(n.case, o); for (const [pats, body] of n.arms) if (pats.some((p) => globRe(fill(p, o).map((x) => ({ t: x.t ?? "", q: x.q }))).test(w))) return run(body, o); return 0; }
    if (n.while || n.for) {
      let c = 0;
      const once = () => { try { c = run(n.body, o); return true; } catch (e) { if (!(e instanceof Loop)) throw e; if (e.n > 1) throw new Loop(e.what, e.n - 1); return e.what !== "break"; } };
      if (n.while) { while ((run(n.while, o) === 0) !== n.until) if (!once()) break; } else for (const w of n.words ? n.words.flatMap((x) => spread(x, o)) : args.slice()) { vars[n.for] = w; if (!once()) break; }
      return c;
    }
    if (n.fn) { fns[n.fn] = n.body; return 0; }
    // A command: its words, then what goes where.
    const all = n.words.flatMap((w) => spread(w, o));
    const before = {};
    for (const [k, w] of n.sets) { if (all.length) before[k] = vars[k]; const c0 = status; vars[k] = text(w, o); if (!all.length && !w.some((p) => p.c !== undefined)) status = c0; }
    const go = (x) => (all.length ? call(all, x) : n.sets.some(([, w]) => w.some((p) => p.c !== undefined)) ? status : 0);
    const c = all[0] === "exec" && all.length === 1 ? 0 : n.redirs.length ? redirect(n.redirs, o, go) : go(o);
    for (const [k, v] of Object.entries(before)) if (v === undefined) delete vars[k]; else vars[k] = v;
    return c;
  };
  const call = (all, o) => {
    const [name, ...a] = all;
    if (fns[name]) { const keep = args; args = a; try { return run(fns[name], o); } catch (e) { if (e instanceof Return) return e.code; throw e; } finally { args = keep; } }
    const b = Object.hasOwn(SELF, name) ? SELF[name] : null;
    if (b) return b(a, o);
    const r = program(name, a, { cwd: dir, input: o.in, env: vars });
    if (r.none && !unanswered) unanswered = [name, ...a].join(" ");
    if (r.wrote) wrote = true;
    o.out += r.stdout ?? ""; o.err += r.stderr ?? "";
    return r.code;
  };
  const SELF = {
    ":": () => 0, true: () => 0, false: () => 1, trap: () => 0, umask: () => 0, wait: () => 0, unalias: () => 0, ulimit: () => 0,
    cd: (a, o) => { const to = a.filter((x) => x !== "--" && x !== "-P")[0] ?? host.home; if (!files.isDir(abs(to))) { o.err += `sh: cd: ${to}: No such file or directory\n`; return 1; } dir = files.real(abs(to)); return 0; },
    pwd: (_a, o) => { o.out += `${dir}\n`; return 0; },
    exit: (a) => { throw new Exit(Number(a[0] ?? status)); }, return: (a) => { throw new Return(Number(a[0] ?? status)); },
    break: (a) => { throw new Loop("break", Number(a[0] ?? 1)); }, continue: (a) => { throw new Loop("continue", Number(a[0] ?? 1)); },
    shift: (a) => { args = args.slice(Number(a[0] ?? 1)); return 0; },
    set: (a) => { const i = a.indexOf("--"); if (i >= 0) args = a.slice(i + 1); return 0; },
    unset: (a) => { for (const k of a) delete vars[k]; return 0; },
    export: (a) => { for (const k of a) { const m = /^(\w+)=([\s\S]*)$/.exec(k); if (m) vars[m[1]] = m[2]; } return 0; },
    local: (a) => SELF.export(a), readonly: (a) => SELF.export(a),
    eval: (a, o) => run(tree(a.join(" ")), o),
    exec: (a, o) => { throw new Exit(call(a, o)); },
    command: (a, o) => { if (a[0] !== "-v") return call(a, o); const has = Object.hasOwn(SELF, a[1]) || fns[a[1]] || program("command", ["-v", a[1]], { cwd: dir, env: vars }).code === 0; if (has) o.out += `/usr/bin/${a[1]}\n`; return has ? 0 : 1; },
    read: (a, o) => { const names = a.filter((x) => x[0] !== "-"); if (!o.in) return 1; const e = o.in.indexOf("\n"), l = e < 0 ? o.in : o.in.slice(0, e); o.in = e < 0 ? "" : o.in.slice(e + 1); const raw = vars.IFS === "" ? [l] : (vars.IFS && vars.IFS.trim() ? l.split(vars.IFS) : l.trim().split(/[ \t]+/)); names.forEach((n, i) => { vars[n] = i === names.length - 1 ? raw.slice(i).join(" ") : raw[i] ?? ""; }); return e < 0 ? 1 : 0; },
  };
  const top = io(input);
  let code;
  try { code = run(tree(script), top); } catch (e) { if (e instanceof Exit) code = e.code; else if (e instanceof Unknown || e instanceof Return || e instanceof Loop) return { none: true, code: 127, stdout: "", stderr: "", note: `the stand-in's shell can't read it: ${e.message}` }; else throw e; }
  return { code: code ?? 0, stdout: top.out, stderr: top.err, wrote, ...(unanswered ? { note: `nobody gave an answer for: ${unanswered.length > 90 ? `${unanswered.slice(0, 89)}…` : unanswered}`, none: false, missing: unanswered } : {}) };
}

// + - * / % comparisons, && || and ?: on whole numbers.
function calc(s) {
  const t = s.match(/\d+|&&|\|\||[<>=!]=|[-+*/%()<>!?:]/g) ?? [];
  let i = 0;
  const level = [["||"], ["&&"], ["==", "!="], ["<", ">", "<=", ">="], ["+", "-"], ["*", "/", "%"]];
  const f = { "||": (a, b) => +(a || b ? 1 : 0), "&&": (a, b) => (a && b ? 1 : 0), "==": (a, b) => +(a === b), "!=": (a, b) => +(a !== b), "<": (a, b) => +(a < b), ">": (a, b) => +(a > b), "<=": (a, b) => +(a <= b), ">=": (a, b) => +(a >= b), "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "/": (a, b) => Math.trunc(a / b), "%": (a, b) => a % b };
  const one = () => { const x = t[i++]; if (x === "(") { const v = all(); i++; return v; } if (x === "-") return -one(); if (x === "+") return one(); if (x === "!") return one() ? 0 : 1; return Number(x ?? 0); };
  const at = (n) => { if (n === level.length) return one(); let v = at(n + 1); while (level[n].includes(t[i])) { const o = t[i++]; v = f[o](v, at(n + 1)); } return v; };
  const all = () => { const v = at(0); if (t[i] !== "?") return v; i++; const a = all(); i++; const b = all(); return v ? a : b; };
  return all();
}
