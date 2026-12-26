// The files a driven mod sees: in memory, made from the demo or --state, never this computer's. A path is absolute
// ("/…"), with "~" already the run's home. asset(path) answers for the package's own files under the app's mods folder.
const norm = (p) => {
  const out = [];
  for (const s of String(p).split("/")) { if (s === "..") out.pop(); else if (s && s !== ".") out.push(s); }
  return `/${out.join("/")}`;
};
const up = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
const gone = (p, what = "No such file or directory") => Object.assign(new Error(`${what}: ${p}`), { code: "ENOENT" });

export class Files {
  constructor(now, asset = () => null) {
    this.at = new Map([["/", { dir: true, mtime: 0 }]]);
    this.now = now;
    this.asset = asset; // the package's text at a path, true for a folder of it, null
    this.changed = () => {};
  }
  // A link's file is read through it (one step at a time, 10 at most).
  real(path) {
    let p = norm(path);
    for (let i = 0; i < 10; i++) {
      const link = [...parents(p), p].find((x) => this.at.get(x)?.link);
      if (!link) break;
      p = norm(this.at.get(link).link + p.slice(link.length));
    }
    return p;
  }
  stat(path) {
    const p = this.real(path), n = this.at.get(p);
    if (n) return n;
    const a = this.asset(p);
    return a === null ? null : a === true ? { dir: true, mtime: 0 } : { text: a, mtime: 0 };
  }
  has(path) { return this.stat(path) !== null; }
  isDir(path) { return Boolean(this.stat(path)?.dir); }
  read(path) { const n = this.stat(path); return n && !n.dir ? n.text : null; }
  mkdir(path, mtime = this.now()) {
    const p = this.real(path);
    if (this.at.has(p)) return;
    if (p !== "/") this.mkdir(up(p), mtime);
    this.at.set(p, { dir: true, mtime });
    this.changed(p);
  }
  write(path, text, mtime = this.now()) {
    const p = this.real(path);
    if (this.isDir(p)) throw new Error(`Is a directory: ${p}`);
    this.mkdir(up(p), mtime);
    this.at.set(p, { text: String(text), mtime, mode: this.at.get(p)?.mode });
    this.changed(p);
  }
  link(to, path) { const p = norm(path); this.mkdir(up(p)); this.at.set(p, { link: norm(to), mtime: this.now() }); this.changed(p); }
  // A folder's names (null: no such folder).
  list(path) {
    const p = this.real(path);
    if (!this.isDir(p)) return null;
    const pre = p === "/" ? "/" : `${p}/`, out = new Set(this.asset(p, true) ?? []);
    for (const k of this.at.keys()) if (k !== "/" && k.startsWith(pre) && !k.slice(pre.length).includes("/")) out.add(k.slice(pre.length));
    return [...out].sort();
  }
  under(path) { const p = norm(path); return [...this.at.keys()].filter((k) => k === p || k.startsWith(p === "/" ? "/" : `${p}/`)).sort(); }
  remove(path) { const p = norm(path), all = this.under(p); for (const k of all) this.at.delete(k); if (all.length) this.changed(p); return all.length > 0; }
  move(from, to) { const a = norm(from), b = norm(to), all = this.under(a); if (!all.length) throw gone(a); this.mkdir(up(b)); for (const k of all) { this.at.set(b + k.slice(a.length), this.at.get(k)); this.at.delete(k); } this.changed(a); this.changed(b); }
  copy(from, to) { const a = this.real(from), b = norm(to); if (!this.has(a)) throw gone(a); if (!this.isDir(a)) return this.write(b, this.read(a)); this.mkdir(b); for (const n of this.list(a)) this.copy(`${a}/${n}`, `${b}/${n}`); }
}
function parents(p) { const out = []; for (let i = p.indexOf("/", 1); i > 0; i = p.indexOf("/", i + 1)) out.push(p.slice(0, i)); return out; }
export { norm, up, gone };
