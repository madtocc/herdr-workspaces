// What herdr-ws-browser reads out of a page, with no imports so `node` can test it directly.
//
// A snapshot is a few lines per page instead of its HTML: headings, text, landmarks, and each
// control as a ref (@e1, @e2…) that click, fill and type take. The functions marked "in the page"
// run inside the browser (through Runtime.evaluate, so any CDP engine runs them); they keep the
// elements a snapshot named in a map on the page (never an attribute: the page's own DOM isn't
// changed), so a ref finds the very element it named, and one from an older snapshot or page is
// refused instead of guessed.

export const REFS_KEY = "herdr.browser.refs";

// In the page: walks the document and returns { gen, title, url, nodes, more }. Each node is
// { d: depth, k: "ref" | "heading" | "text" | "group", ... }.
function snapshotInPage(opts) {
  const KEY = Symbol.for("herdr.browser.refs");
  const prev = window[KEY];
  const gen = (prev && prev.gen ? prev.gen : 0) + 1;
  const els = [];
  const nodes = [];
  const max = opts.maxNodes || 4000;
  let more = false;
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK", "TITLE", "BASE", "SVG", "CANVAS", "OBJECT", "EMBED"]);
  const INLINE = new Set(["A", "SPAN", "B", "STRONG", "I", "EM", "CODE", "SMALL", "MARK", "ABBR", "SUP", "SUB", "LABEL", "TIME", "U", "S", "KBD", "BR", "IMG", "Q", "CITE", "DFN", "VAR", "SAMP", "DATA", "BDI", "BDO", "WBR", "DEL", "INS", "FONT"]);
  const ROLES = new Set(["button", "link", "checkbox", "radio", "switch", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "combobox", "textbox", "searchbox", "slider", "spinbutton", "listbox", "treeitem"]);
  const LANDMARKS = { NAV: "navigation", MAIN: "main", HEADER: "banner", FOOTER: "contentinfo", ASIDE: "complementary", FORM: "form", DIALOG: "dialog", TABLE: "table", FIELDSET: "group" };
  const LANDMARK_ROLES = new Set(["navigation", "main", "banner", "contentinfo", "complementary", "form", "dialog", "alertdialog", "search", "region", "table", "tablist", "menu", "menubar", "toolbar", "alert", "status"]);
  // opts.whole: nothing is cut here (only spaces squashed), so the daemon can redact a secret
  // before it cuts (clipNodes, the same lengths).
  const squash = (s, n) => {
    const t = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
    return !opts.whole && t.length > n ? t.slice(0, n - 1) + "…" : t;
  };
  const attr = (el, a) => (el.getAttribute ? el.getAttribute(a) : null);
  function hidden(el) {
    if (el.hidden || attr(el, "aria-hidden") === "true") return true;
    if (el.tagName === "INPUT" && String(el.type).toLowerCase() === "hidden") return true;
    try {
      if (typeof el.checkVisibility === "function") return !el.checkVisibility();
      const cs = getComputedStyle(el);
      return cs.display === "none" || cs.visibility === "hidden";
    } catch (e) {
      return false;
    }
  }
  function roleOf(el) {
    const r = (attr(el, "role") || "").trim().split(/\s+/)[0].toLowerCase();
    if (r) return r;
    const tag = el.tagName;
    if (tag === "A") return el.hasAttribute("href") ? "link" : "";
    if (tag === "BUTTON" || tag === "SUMMARY") return "button";
    if (tag === "SELECT") return el.multiple || el.size > 1 ? "listbox" : "combobox";
    if (tag === "TEXTAREA") return "textbox";
    if (tag === "INPUT") {
      const t = String(el.type || "text").toLowerCase();
      if (["button", "submit", "reset", "image"].includes(t)) return "button";
      if (t === "checkbox") return "checkbox";
      if (t === "radio") return "radio";
      if (t === "range") return "slider";
      if (t === "number") return "spinbutton";
      if (t === "search") return "searchbox";
      if (t === "file") return "button";
      return "textbox";
    }
    if (el.isContentEditable || attr(el, "contenteditable") === "true" || attr(el, "contenteditable") === "") return "textbox";
    if (/^H[1-6]$/.test(tag)) return "heading";
    return "";
  }
  function interactive(el, role) {
    if (ROLES.has(role)) return true;
    if (attr(el, "onclick") !== null) return true;
    const ti = attr(el, "tabindex");
    return ti !== null && Number(ti) >= 0 && role === "" && el !== document.body;
  }
  function labelText(el) {
    if (el.id) {
      try {
        const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (l) return l.textContent;
      } catch (e) { /* no CSS.escape */ }
    }
    const wrap = el.closest ? el.closest("label") : null;
    if (wrap) {
      let t = "";
      for (const n of wrap.childNodes) if (n !== el && !(n.contains && n.contains(el))) t += " " + (n.textContent || "");
      return t;
    }
    return "";
  }
  function nameOf(el, role) {
    const a = attr(el, "aria-label");
    if (a && a.trim()) return squash(a, 120);
    const lb = attr(el, "aria-labelledby");
    if (lb) {
      const t = lb.split(/\s+/).map((id) => { const n = document.getElementById(id); return n ? n.textContent : ""; }).join(" ");
      if (t.trim()) return squash(t, 120);
    }
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
      const t = String(el.type || "").toLowerCase();
      if (tag === "INPUT" && ["button", "submit", "reset"].includes(t)) return squash(el.value || (t === "submit" ? "Submit" : t === "reset" ? "Reset" : ""), 120);
      if (tag === "INPUT" && t === "image") return squash(attr(el, "alt") || "Submit", 120);
      const l = labelText(el);
      if (l.trim()) return squash(l, 120);
      return squash(attr(el, "placeholder") || attr(el, "title") || attr(el, "name") || "", 120);
    }
    let t = el.innerText !== undefined ? el.innerText : el.textContent;
    if (!t || !t.trim()) {
      const img = el.querySelector ? el.querySelector("img[alt]") : null;
      t = (img && attr(img, "alt")) || attr(el, "title") || "";
    }
    return squash(t, 120);
  }
  function hrefOf(el) {
    const raw = attr(el, "href") || "";
    try {
      const u = new URL(raw, location.href);
      if (u.origin === location.origin) return squash(u.pathname + u.search + u.hash, 100);
      return squash(u.href, 100);
    } catch (e) {
      return squash(raw, 100);
    }
  }
  function refNode(el, role, d) {
    els.push(el);
    const n = { d, k: "ref", n: els.length, role: role || "clickable", name: nameOf(el, role) };
    const tag = el.tagName;
    const flags = [];
    if (tag === "INPUT" || tag === "TEXTAREA") {
      const t = String(el.type || "text").toLowerCase();
      if (tag === "INPUT" && !["text", "button", "submit", "reset", "checkbox", "radio"].includes(t)) n.type = t;
      if (!["button", "submit", "reset", "image", "checkbox", "radio", "file"].includes(t)) {
        n.value = t === "password" ? (el.value ? `(${el.value.length} chars)` : "") : squash(el.value, 80);
        if (el.readOnly) flags.push("readonly");
      }
      if (el.required) flags.push("required");
    }
    if (tag === "SELECT") {
      const o = el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null;
      n.value = o ? squash(o.text, 80) : "";
      const opts = [];
      for (const op of el.options || []) { if (opts.length >= 12) { opts.push("…"); break; } opts.push(squash(op.text, 30)); }
      n.options = opts;
    }
    if (role === "link") n.href = hrefOf(el);
    if (el.disabled || attr(el, "aria-disabled") === "true") flags.push("disabled");
    if (el.checked || attr(el, "aria-checked") === "true") flags.push("checked");
    if (attr(el, "aria-selected") === "true") flags.push("selected");
    const ex = attr(el, "aria-expanded");
    if (ex === "true") flags.push("expanded");
    else if (ex === "false") flags.push("collapsed");
    if (document.activeElement === el) flags.push("focused");
    if (flags.length) n.flags = flags;
    return n;
  }
  function push(node) {
    if (nodes.length >= max) {
      more = true;
      return false;
    }
    nodes.push(node);
    return true;
  }
  function hasInteractive(el) {
    if (!el.querySelector) return false;
    return !!el.querySelector("a[href],button,input,select,textarea,summary,[role],[onclick],[contenteditable],[tabindex]");
  }
  let run = "";
  let runDepth = 0;
  let runList = false;
  function flush() {
    const t = squash(run, opts.lineChars || 300);
    // A run of separators alone ("|", "(", "·") says nothing.
    if (t && /[\p{L}\p{N}]/u.test(t)) push(opts.whole && runList ? { d: runDepth, k: "text", text: t, list: true } : { d: runDepth, k: "text", text: runList ? "- " + t : t });
    run = "";
    runList = false;
  }
  function walk(el, d, inList) {
    if (more) return;
    for (const node of el.childNodes) {
      if (more) return;
      if (node.nodeType === 3) {
        if (node.nodeValue && node.nodeValue.trim()) {
          if (!run) { runDepth = d; runList = inList; }
          run += node.nodeValue;
        }
        continue;
      }
      if (node.nodeType !== 1) continue;
      const tag = node.tagName.toUpperCase();
      if (SKIP.has(tag) || hidden(node)) continue;
      if (tag === "BR") { run += " "; continue; }
      if (tag === "IFRAME") { flush(); push({ d, k: "group", role: "iframe", name: squash(attr(node, "title") || attr(node, "src") || "", 80) }); continue; }
      const role = roleOf(node);
      if (role === "heading") {
        flush();
        const level = /^H([1-6])$/.test(tag) ? Number(tag[1]) : Number(attr(node, "aria-level")) || 2;
        push({ d, k: "heading", level, text: squash(node.innerText !== undefined ? node.innerText : node.textContent, 200) });
        if (hasInteractive(node)) walkRefsOnly(node, d + 1);
        continue;
      }
      if (interactive(node, role)) {
        flush();
        push(refNode(node, role, d));
        // A control's own parts aren't controls, but a link or button may hold other controls.
        if (["link", "button", "clickable", "tab", "menuitem", "treeitem", "option"].includes(role || "clickable") && hasInteractive(node)) walkRefsOnly(node, d + 1);
        if (node.shadowRoot) walk(node.shadowRoot, d + 1, false);
        continue;
      }
      // A table laid out for looks (no header cell, no caption) is no landmark.
      const layoutTable = tag === "TABLE" && !role && !node.querySelector("th,caption");
      const lm = LANDMARK_ROLES.has(role) ? role : layoutTable ? null : LANDMARKS[tag];
      if (lm) {
        flush();
        const name = attr(node, "aria-label") || (tag === "TABLE" && node.querySelector("caption") ? node.querySelector("caption").textContent : "") || (tag === "FIELDSET" && node.querySelector("legend") ? node.querySelector("legend").textContent : "");
        push({ d, k: "group", role: lm, name: squash(name, 80) });
        walk(node, d + 1, false);
        flush();
        if (node.shadowRoot) walk(node.shadowRoot, d + 1, false);
        continue;
      }
      // A label's words are its control's name: the control's line says them.
      if (tag === "LABEL") {
        const f = attr(node, "for");
        if (f && document.getElementById(f)) continue;
        if (node.querySelector && node.querySelector("input,select,textarea")) { flush(); walkRefsOnly(node, d); continue; }
      }
      if (INLINE.has(tag) && !hasInteractive(node) && !node.shadowRoot) {
        const t = tag === "IMG" ? attr(node, "alt") || "" : node.innerText !== undefined ? node.innerText : node.textContent;
        if (t && t.trim()) {
          if (!run) { runDepth = d; runList = inList; }
          run += (tag === "IMG" ? ` [image: ${t}] ` : t);
        }
        continue;
      }
      if (INLINE.has(tag)) { walk(node, d, inList); continue; }
      // A block: what came before it is one line, what's inside it is its own.
      flush();
      const li = tag === "LI" || role === "listitem";
      walk(node, d, li);
      flush();
      if (node.shadowRoot) { walk(node.shadowRoot, d, false); flush(); }
    }
  }
  function walkRefsOnly(el, d) {
    for (const node of el.querySelectorAll ? el.querySelectorAll("*") : []) {
      if (more) return;
      if (hidden(node)) continue;
      const role = roleOf(node);
      if (role !== "heading" && interactive(node, role)) push(refNode(node, role, d));
    }
  }
  if (document.body) walk(document.body, 0, false);
  flush();
  window[KEY] = { gen, els };
  return { gen, title: document.title || "", url: location.href, nodes, more, refs: els.length };
}

// In the page: finds a target ({ ref, gen } or { selector }) and does `action` on it.
// Answers { ok, role, name, ... } or { error: "stale" | "gone" | "none" | "disabled" | "kind", ... }.
function actInPage(target, action, value) {
  const KEY = Symbol.for("herdr.browser.refs");
  let el = null;
  let count = 1;
  if (target.ref) {
    const st = window[KEY];
    if (!st || st.gen !== target.gen) return { error: "stale" };
    el = st.els[target.ref - 1];
    if (!el) return { error: "none" };
    if (!el.isConnected) return { error: "gone" };
  } else {
    let all;
    try {
      all = document.querySelectorAll(target.selector);
    } catch (e) {
      return { error: "selector", message: String(e && e.message ? e.message : e) };
    }
    count = all.length;
    if (!count) return { error: "none" };
    el = all[0];
  }
  const tag = el.tagName;
  // Its name the way snapshot says it; never from a field's value (a password's).
  let name = el.getAttribute("aria-label") || "";
  if (!name && (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA")) {
    const t = String(el.type || "").toLowerCase();
    if (tag === "INPUT" && ["button", "submit", "reset"].includes(t)) name = el.value;
    if (!name && el.id) {
      try { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) name = l.textContent; } catch (e) { /* no CSS.escape */ }
    }
    if (!name && el.closest && el.closest("label")) name = el.closest("label").textContent;
    if (!name) name = el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("name") || "";
  } else if (!name) name = el.innerText !== undefined ? el.innerText : el.textContent;
  // Whole: the daemon cuts it to 80 after redacting (clipAct).
  name = String(name || "").replace(/\s+/g, " ").trim();
  const desc = { tag: tag.toLowerCase(), name, count };
  try { if (el.scrollIntoView) el.scrollIntoView({ block: "center" }); } catch (e) { /* not laid out */ }
  if (action === "focus") {
    try { el.focus(); } catch (e) { /* not focusable */ }
    try {
      if (typeof el.value === "string" && el.setSelectionRange && /^(text|search|url|tel|password|email|)$/i.test(el.type || "")) el.setSelectionRange(el.value.length, el.value.length);
    } catch (e) { /* no selection on this type */ }
    return { ok: true, focused: document.activeElement === el, ...desc };
  }
  if (el.disabled || el.getAttribute("aria-disabled") === "true") return { error: "disabled", ...desc };
  if (action === "click") {
    try { el.focus(); } catch (e) { /* not focusable */ }
    const opts = { bubbles: true, cancelable: true, composed: true, view: window, button: 0 };
    const fire = (type, Ctor) => {
      try { el.dispatchEvent(new Ctor(type, opts)); } catch (e) { try { el.dispatchEvent(new MouseEvent(type, opts)); } catch (e2) { /* no such event */ } }
    };
    const P = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
    fire("pointerdown", P);
    fire("mousedown", MouseEvent);
    fire("pointerup", P);
    fire("mouseup", MouseEvent);
    el.click();
    return { ok: true, ...desc, checked: typeof el.checked === "boolean" ? el.checked : undefined };
  }
  if (action === "fill") {
    const v = String(value);
    const fireAll = () => {
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    if (tag === "SELECT") {
      let hit = -1;
      for (let i = 0; i < el.options.length; i++) if (el.options[i].value === v) { hit = i; break; }
      if (hit < 0) for (let i = 0; i < el.options.length; i++) if (el.options[i].text.trim() === v.trim()) { hit = i; break; }
      if (hit < 0) return { error: "option", ...desc, options: Array.from(el.options).slice(0, 20).map((o) => o.text.trim()) };
      el.selectedIndex = hit;
      fireAll();
      return { ok: true, ...desc, value: el.options[hit].text.trim() };
    }
    if (tag === "INPUT" || tag === "TEXTAREA") {
      const t = String(el.type || "text").toLowerCase();
      if (["checkbox", "radio", "button", "submit", "reset", "image", "file"].includes(t)) return { error: "kind", ...desc, type: t };
      if (el.readOnly) return { error: "readonly", ...desc };
      try { el.focus(); } catch (e) { /* not focusable */ }
      // The prototype's setter, so a framework that wraps .value (React) sees the change.
      let set = null;
      try {
        let p = Object.getPrototypeOf(el);
        while (p && !set) {
          const d = Object.getOwnPropertyDescriptor(p, "value");
          if (d && d.set) set = d.set;
          p = Object.getPrototypeOf(p);
        }
      } catch (e) { /* no descriptors */ }
      if (set) set.call(el, v);
      else el.value = v;
      fireAll();
      return { ok: true, ...desc, value: t === "password" ? `(${v.length} chars)` : el.value };
    }
    if (el.isContentEditable || el.getAttribute("contenteditable") !== null) {
      try { el.focus(); } catch (e) { /* not focusable */ }
      el.textContent = v;
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      return { ok: true, ...desc, value: v };
    }
    return { error: "kind", ...desc };
  }
  return { error: "action" };
}

// In the page: the page's text (text, markdown or html), all of it or one selector's.
function textInPage(opts) {
  let root = document.body || document.documentElement;
  if (opts.selector) {
    try {
      root = document.querySelector(opts.selector);
    } catch (e) {
      return { error: "selector", message: String(e && e.message ? e.message : e) };
    }
    if (!root) return { error: "none" };
  }
  if (!root) return { text: "" };
  if (opts.format === "html") return { text: root.outerHTML };
  if (opts.format !== "markdown") return { text: root.innerText !== undefined ? root.innerText : root.textContent };
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "SVG", "CANVAS", "IFRAME"]);
  const out = [];
  const hidden = (el) => {
    if (el.hidden || el.getAttribute("aria-hidden") === "true") return true;
    try { return typeof el.checkVisibility === "function" ? !el.checkVisibility() : false; } catch (e) { return false; }
  };
  const abs = (h) => { try { return new URL(h, location.href).href; } catch (e) { return h; } };
  function inline(el) {
    let s = "";
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { s += n.nodeValue; continue; }
      if (n.nodeType !== 1 || SKIP.has(n.tagName) || hidden(n)) continue;
      const t = n.tagName;
      if (t === "BR") s += "\n";
      else if (t === "A" && n.getAttribute("href")) s += `[${inline(n).replace(/\s+/g, " ").trim()}](${abs(n.getAttribute("href"))})`;
      else if (t === "IMG") s += n.getAttribute("alt") ? `![${n.getAttribute("alt")}]` : "";
      else if (t === "STRONG" || t === "B") s += `**${inline(n)}**`;
      else if (t === "EM" || t === "I") s += `*${inline(n)}*`;
      else if (t === "CODE") s += "`" + n.textContent + "`";
      else s += inline(n);
    }
    return s;
  }
  const BLOCK = new Set(["P", "DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "NAV", "ASIDE", "FORM", "FIELDSET", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "BLOCKQUOTE", "PRE", "H1", "H2", "H3", "H4", "H5", "H6", "DL", "DT", "DD", "FIGURE", "FIGCAPTION", "HR", "BODY", "DETAILS", "SUMMARY", "DIALOG"]);
  function hasBlock(el) {
    for (const c of el.children) if (BLOCK.has(c.tagName) || hasBlock(c)) return true;
    return false;
  }
  function block(el, prefix) {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { if (n.nodeValue.trim()) out.push(prefix + n.nodeValue.replace(/\s+/g, " ").trim()); continue; }
      if (n.nodeType !== 1 || SKIP.has(n.tagName) || hidden(n)) continue;
      const t = n.tagName;
      const line = () => inline(n).replace(/[ \t]+/g, " ").replace(/\n\s*/g, "\n").trim();
      if (/^H[1-6]$/.test(t)) { out.push(""); out.push("#".repeat(Number(t[1])) + " " + line()); out.push(""); }
      else if (t === "PRE") { out.push("```"); out.push(n.textContent.replace(/\n$/, "")); out.push("```"); }
      else if (t === "HR") out.push("---");
      else if (t === "UL" || t === "OL") {
        let i = 1;
        for (const li of n.children) {
          if (li.tagName !== "LI" || hidden(li)) continue;
          const mark = t === "OL" ? `${i++}. ` : "- ";
          if (hasBlock(li)) { out.push(prefix + mark.trim()); block(li, prefix + "  "); } else out.push(prefix + mark + liText(li).trim());
        }
        out.push("");
      } else if (t === "TABLE" && n.querySelector("th,caption")) {
        const rows = Array.from(n.querySelectorAll("tr")).slice(0, 200);
        rows.forEach((r, i) => {
          const cells = Array.from(r.children).map((c) => inline(c).replace(/\s+/g, " ").trim().replace(/\|/g, "\\|"));
          out.push(prefix + "| " + cells.join(" | ") + " |");
          if (i === 0) out.push(prefix + "|" + cells.map(() => " --- |").join(""));
        });
        out.push("");
      } else if (t === "BLOCKQUOTE") block(n, prefix + "> ");
      else if (BLOCK.has(t) || hasBlock(n)) { if (hasBlock(n)) block(n, prefix); else { const l = line(); if (l) out.push(prefix + l); if (t === "P") out.push(""); } }
      else { const l = line(); if (l) out.push(prefix + l); }
    }
  }
  // Inline text inside a list item, without the item's nested lists.
  function liText(li) { return inline(li).replace(/\s+/g, " "); }
  block(root, "");
  return { text: out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n" };
}

// In the page: whether a wait is over ({ selector } shown, or { text } on the page).
function waitInPage(opts) {
  if (opts.selector) {
    let el;
    try {
      el = document.querySelector(opts.selector);
    } catch (e) {
      return { error: "selector", message: String(e && e.message ? e.message : e) };
    }
    if (!el) return { done: false };
    try { if (typeof el.checkVisibility === "function" && !el.checkVisibility()) return { done: false, hidden: true }; } catch (e) { /* no layout */ }
    return { done: true };
  }
  const body = document.body;
  const t = body ? (body.innerText !== undefined ? body.innerText : body.textContent) : "";
  return { done: String(t).includes(opts.text) };
}

const call = (fn, ...args) => `(${fn.toString()})(${args.map((a) => JSON.stringify(a === undefined ? null : a)).join(", ")})`;

export const snapshotExpression = (opts = {}) => call(snapshotInPage, opts);
export const actExpression = (target, action, value) => call(actInPage, target, action, value);
export const textExpression = (opts = {}) => call(textInPage, opts);
export const waitExpression = (opts = {}) => call(waitInPage, opts);

// One snapshot node as a line.
// What snapshotInPage({ whole: true }) gave, cut as the page cuts by default: a text run 300 (its
// "- " for a list item after), a heading 200, a control's name 120, its link 100, its value 80, an
// option 30, a landmark's or frame's name 80. Run after redaction, so a secret is never cut in two.
export function clipNodes(nodes, { lineChars = 300 } = {}) {
  const clip = (s, n) => (typeof s === "string" && s.length > n ? s.slice(0, n - 1) + "…" : s);
  return (nodes || []).map((x) => {
    const n = { ...x };
    if (n.k === "text") {
      n.text = clip(n.text, lineChars);
      if (n.list) n.text = "- " + n.text;
      delete n.list;
    } else if (n.k === "heading") n.text = clip(n.text, 200);
    else if (n.k === "group") n.name = clip(n.name, 80);
    else if (n.k === "ref") {
      n.name = clip(n.name, 120);
      if (n.href !== undefined) n.href = clip(n.href, 100);
      if (n.value !== undefined) n.value = clip(n.value, 80);
      if (Array.isArray(n.options)) n.options = n.options.map((o) => (o === "…" ? o : clip(o, 30)));
    }
    return n;
  });
}

// An action's answer cut after redaction: the element's name to 80 characters.
export function clipAct(r) {
  if (!r || typeof r.name !== "string" || r.name.length <= 80) return r;
  return { ...r, name: r.name.slice(0, 80) };
}

export function nodeLine(n, { indent = true } = {}) {
  const pad = indent ? "  ".repeat(Math.max(0, Math.min(n.d || 0, 12))) : "";
  if (n.k === "heading") return `${pad}${"#".repeat(Math.max(1, Math.min(6, n.level || 2)))} ${n.text}`;
  if (n.k === "text") return `${pad}${n.text}`;
  if (n.k === "group") return `${pad}[${n.role}${n.name ? ` "${n.name}"` : ""}]`;
  const kind = n.type ? `${n.role} ${n.type}` : n.role;
  let s = `${pad}@e${n.n} [${kind}]`;
  if (n.name) s += ` "${n.name}"`;
  if (n.value !== undefined) s += ` value="${String(n.value).replace(/"/g, '\\"')}"`;
  if (n.options && n.options.length) s += ` options: ${n.options.join(" | ")}`;
  if (n.href) s += ` -> ${n.href}`;
  if (n.flags && n.flags.length) s += ` (${n.flags.join(", ")})`;
  return s;
}

// A snapshot as text: a title line, then a line per node (only controls with interactive), cut
// at maxChars with a note.
export function formatSnapshot(snap, { interactive = false, maxChars = 0 } = {}) {
  const nodes = (snap.nodes || []).filter((n) => !interactive || n.k === "ref");
  const lines = [`${snap.title ? snap.title : "(no title)"} · ${snap.url || ""}`];
  for (const n of nodes) lines.push(nodeLine(n, { indent: !interactive }));
  const refs = nodes.filter((n) => n.k === "ref").length;
  if (!refs) lines.push(interactive ? "(no controls on this page)" : "(no controls on this page: text shows its words)");
  if (snap.more) lines.push(`[the page is longer: ${snap.nodes.length} nodes shown; text --selector reads one part]`);
  const text = lines.join("\n") + "\n";
  if (!(maxChars > 0) || text.length <= maxChars) return { text, truncated: false, refs };
  // Cut at a line, saying how much was left and how many refs it held.
  let used = 0;
  let kept = 0;
  for (; kept < lines.length; kept++) {
    if (used + lines[kept].length + 1 > maxChars) break;
    used += lines[kept].length + 1;
  }
  const rest = lines.slice(kept);
  const restRefs = rest.filter((l) => /^\s*@e\d+ /.test(l)).length;
  const hint = interactive ? "--max-chars N shows more" : "--interactive lists only the controls, --max-chars N shows more";
  return {
    text: lines.slice(0, kept).join("\n") + `\n[truncated: ${rest.length} more lines${restRefs ? `, ${restRefs} refs among them` : ""}; ${hint}]\n`,
    truncated: true,
    refs,
  };
}

// What an action's answer says when it failed, as { kind, message }.
export function actProblem(r, label) {
  if (!r || r.ok) return null;
  switch (r.error) {
    case "stale":
      return { kind: "not_found", message: `${label} is from an older snapshot or page: run herdr-ws-browser snapshot again` };
    case "gone":
      return { kind: "not_found", message: `${label} is no longer on the page: run herdr-ws-browser snapshot again` };
    case "none":
      return { kind: "not_found", message: `nothing on the page matches ${label}` };
    case "selector":
      return { kind: "usage", message: `${label} isn't a CSS selector the page takes (${r.message || "invalid"})` };
    case "disabled":
      return { kind: "refused", message: `${label} (${r.tag} "${r.name}") is disabled` };
    case "readonly":
      return { kind: "refused", message: `${label} (${r.tag} "${r.name}") is read-only` };
    case "option":
      return { kind: "not_found", message: `${label} has no option like that; it has: ${(r.options || []).join(" | ")}` };
    case "kind":
      return { kind: "usage", message: `${label} (${r.tag}${r.type ? ` ${r.type}` : ""}) doesn't take text: ${r.type === "checkbox" || r.type === "radio" ? "click it" : "fill takes inputs, text areas, selects and editable areas"}` };
    default:
      return { kind: "failed", message: `${label}: ${r.error}` };
  }
}
