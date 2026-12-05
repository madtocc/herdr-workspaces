// ws-settings' main.js, built from Herdr's own Settings window so the package's Features, Agents
// and Experimental pages can be sections of it. Herdr's window is its bundled mod frame-settings
// (frame/settings/main.js under the app home), rewritten at every start, with a fixed list of
// sections; a mod can't add one. So ws-settings is a copy of it with a few small patches,
// rebuilt by the switcher's sidebar copy whenever Herdr's file changes (main.js: settingsCopy()),
// so Herdr's own sections stay current. When Herdr changed the file so that a patch no longer
// finds its place, the copy is the fallback instead: a window with our sections alone and a
// button to Herdr's Settings.
//
// No imports, so node can test it: buildSettings(source, meta) -> { ok, text, why }.

export const SOURCE = "frame/settings/main.js"; // under the app home: Herdr's Settings window
export const TARGET = "mods/ws-settings/main.js"; // under the app home: ours
export const EXTRAS = "./extras.js"; // the Features, Agents and Experimental pages, beside ws-settings' main.js

// FNV-1a over the text: which source a copy was built from (not for security).
export function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

// Names the patches add at the top level of Herdr's file: none may be there already.
const OURS = ["packagePage", "packageInit", "askedSection", "updatesBlock", "updatesDot", "PACKAGE_SECTIONS", "HERDR_SECTIONS"];

const count = (text, piece) => text.split(piece).length - 1;

function header(meta, from, note) {
  return `// GENERATED: don't edit. ws-settings is Herdr's Settings window (its bundled mod frame-settings,
// ${SOURCE}) with the Workspaces package's Features, Agents and Experimental sections (extras.js).
// Written by the ws-switcher mod (settingsbuild.js) from Herdr ${meta.version || "(unknown version)"}'s file, ${from}.
// ${note}
`;
}

// Each patch finds its place exactly once, or the build stops with why.
function patch(source) {
  let s = source;
  const fail = (why) => ({ ok: false, why });

  if (/\bfrom\s*["']\.\.?\//.test(s) || /\bimport\s*\(\s*["']\.\.?\//.test(s)) return fail("it imports files of its own folder, which a copy can't reach");
  const taken = OURS.find((n) => new RegExp(`\\b${n}\\b`).test(s));
  if (taken) return fail(`it already uses the name ${taken}`);

  // 0. Names Herdr's "herdr" module gives only to its own Settings (frame-settings), never to a mod
  // like ours, which then doesn't load at all ("Could not find export …"): dropped from the import,
  // with a stand-in (frameOnly).
  const frame = frameOnly(s);
  if (!frame.ok) return frame;
  s = frame.text;

  // 1. Icons: Herdr's stay frame/settings/<name>.svg; a full path (ours) is used as it is.
  const icon = "const I = (name) => `frame/settings/${name}.svg`;";
  if (count(s, icon) !== 1) return fail("its icon helper I() isn't the one this copy knows");
  s = s.replace(icon, "const I = (name) => (name.includes(\"/\") ? name : `frame/settings/${name}.svg`);");

  // 2. The sections: Herdr's list, then ours (extras.js PACKAGE_SECTIONS: Features, Agents, Experimental).
  const start = "const SECTIONS = [";
  if (count(s, start) !== 1) return fail("its list of sections (SECTIONS) isn't where this copy looks");
  const at = s.indexOf(start);
  const end = s.indexOf("\n];", at);
  if (end < 0) return fail("its list of sections (SECTIONS) doesn't end where this copy looks");
  const list = s.slice(at + start.length - 1, end + 3);
  if (count(list, "[") !== count(list, "]")) return fail("its list of sections (SECTIONS) isn't one this copy can follow");
  s = `${s.slice(0, at)}const HERDR_SECTIONS = [${s.slice(at + start.length, end + 3)}\nconst SECTIONS = [...HERDR_SECTIONS, ...PACKAGE_SECTIONS];${s.slice(end + 3)}`;

  // 2b. A line in the list between Herdr's sections and ours, above our first one's row (1px in border,
  // 10px in from each side, 5px above and below): the row gets that room above it, the line drawn in it.
  const row = /(SECTIONS\.map\(\(s\) => \{\s*const on = s\.id === this\.section;\s*return h_flex\(\))/g;
  if ((s.match(row) ?? []).length !== 1) return fail("the list's rows of sections aren't drawn where this copy looks");
  if (!/import\s*\{[^}]*\bdiv\b[^}]*\}\s*from\s*"gpui-kit"/.test(s)) return fail("it doesn't import div, which the list's line needs");
  s = s.replace(row, (m) => `${m}.relative().when(s.id === PACKAGE_SECTIONS[0].id && HERDR_SECTIONS.length > 0, (el) => el.mt(11).child(div().absolute().top(-6).left(10).right(10).h(1).bg(t.border)))`);

  // 3. The section to open: Herdr's props (app.settings), else the one asked for through shared state.
  const asked = "const asked = props()?.section;";
  if (count(s, asked) !== 1) return fail("the section it opens on isn't read where this copy looks");
  s = s.replace(asked, "const asked = props()?.section ?? askedSection();");

  // 4. The body: our page for our sections, else Herdr's pages.
  const pages = s.match(/this\.section === "look"(\s*)\?/g) ?? [];
  if (pages.length !== 1) return fail("the body that picks a section's page isn't the one this copy knows");
  s = s.replace(/this\.section === "look"(\s*)\?/, (_m, ws) => `PACKAGE_SECTIONS.some((s) => s.id === this.section)${ws}? packagePage(this)${ws}: this.section === "look"${ws}?`);

  // 4b. Updates: the Updates row's dot in the list also lights for a newer Workspaces release
  // (extras.js updatesDot()), and Herdr's updates(t) page gets the Workspaces group under its own
  // (updatesBlock(), added below with the init).
  const dot = /s\.id === "updates" && waiting\b/g;
  if ((s.match(dot) ?? []).length !== 1) return fail("the Updates row's dot in the list isn't drawn where this copy looks");
  s = s.replace(dot, 's.id === "updates" && (waiting || updatesDot())');
  if ((s.match(/^ {2}updates\(t\) \{$/gm) ?? []).length !== 1) return fail("its Updates page (updates(t)) isn't the one this copy knows");

  // 5. Our pages' state, set up after Herdr's init.
  const cls = s.match(/^export default class (\w+) extends View \{/gm) ?? [];
  if (cls.length !== 1) return fail("its window class isn't declared the way this copy knows");
  const name = cls[0].match(/class (\w+)/)[1];
  if (!/^ {2}init\(/m.test(s)) return fail("its window has no init() this copy can follow");
  s = `${s.replace(/\s*$/, "")}

// ws-settings: the package pages' state, read once the window has set up its own.
{
  const herdrInit = ${name}.prototype.init;
  ${name}.prototype.init = function (p, cx) {
    herdrInit.call(this, p, cx);
    packageInit(this, cx);
  };
  // Workspaces' own updates under Herdr's and herdr-core's.
  const herdrUpdates = ${name}.prototype.updates;
  ${name}.prototype.updates = function (t) {
    const page = herdrUpdates.call(this, t);
    return page && typeof page.child === "function" ? page.child(updatesBlock(this)) : page;
  };
}
`;
  s = scrollNav(s);
  return { ok: true, text: `import { packagePage, packageInit, askedSection, updatesBlock, updatesDot, PACKAGE_SECTIONS } from "${EXTRAS}";\n${s}` };
}

// 0. What Herdr's "herdr" module gives only to frame-settings, with what the copy uses instead.
// unavailableLayoutOptions (Herdr 0.1.19): the shown layout's options that need a mod which isn't
// there, by option ({ key: { blocked: { value: [mod, …] } } }); Settings adds "Requires mod: …" to
// such an option's row. Empty here: every option shows as Herdr shows it with all its mods in place.
export const FRAME_ONLY = {
  unavailableLayoutOptions: "() => ({})",
};

// The import from "herdr" without the frame-only names, and a stand-in for each one it had. Not
// imported (0.1.18): the text as it is. Imported, but not in the one `import { … } from "herdr";`
// this knows: the build stops (the fallback), because the copy wouldn't load.
export function frameOnly(s) {
  const used = Object.keys(FRAME_ONLY).filter((n) => new RegExp(`\\b${n}\\b`).test(s));
  if (!used.length) return { ok: true, text: s };
  const imports = [...s.matchAll(/^import\s*\{([^}]*)\}\s*from\s*"herdr";?[ \t]*$/gm)];
  if (imports.length !== 1) return { ok: false, why: `its import from "herdr" (with ${used[0]}) isn't one this copy knows` };
  const [line, names] = imports[0];
  const list = names.split(",").map((n) => n.trim()).filter(Boolean);
  const dropped = list.filter((n) => Object.hasOwn(FRAME_ONLY, n));
  const missed = used.find((n) => !dropped.includes(n));
  if (missed) return { ok: false, why: `it uses ${missed}, which only Herdr's own Settings can import, in a way this copy doesn't know` };
  const kept = list.filter((n) => !dropped.includes(n));
  const stand = dropped.map((n) => `const ${n} = ${FRAME_ONLY[n]}; // ws-settings: only Herdr's own Settings gets ${n}`).join("\n");
  return { ok: true, text: s.replace(line, `import { ${kept.join(", ")} } from "herdr";\n${stand}`) };
}

// 6. The list of sections scrolls when it's taller than the window: with ours added it no longer
// fits 0.1.18's 620px. Herdr's own list scrolls in its files after 0.1.18 (an "st-nav" scroll
// area around it), and then this has nothing to do. In 0.1.18 the list goes in on one line,
// `.child(nav.h_full()…)`: wrapped there the way Herdr's newer file does it. The scroll area
// needs the list's width (`.w(n)` where nav is made), or it takes the whole row and the page
// beside it gets none. Not found: the list doesn't scroll, but the window is still Herdr's
// (no fallback for this one).
const NAV = ".child(nav.h_full()";
export function scrollNav(s) {
  if (s.includes('"st-nav"')) return s;
  const made = s.match(/const nav = v_flex\(\)([^;]*?)\.children\(/);
  const width = made?.[1].match(/^\s*\.w\((\d+)\)\s*$/m)?.[1];
  const lines = s.split("\n");
  const at = lines.findIndex((l) => l.includes(NAV));
  if (!width || at < 0 || count(s, NAV) !== 1 || count(lines[at], "(") !== count(lines[at], ")")) return s;
  lines[at] = `${lines[at].replace(NAV, `.child(div().id("st-nav").flex_none().w(${width}).h_full().min_h(0).overflow_y_scrollbar().child(nav.min_h_full()`).replace(/\s*$/, "")})`;
  return lines.join("\n");
}

// The window when Herdr's can't be followed: our sections with a left list, and a way to Herdr's own Settings.
function fallback() {
  return `import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { theme, run, props, closeOverlay } from "herdr";
import { packagePage, packageInit, askedSection, PACKAGE_SECTIONS } from "${EXTRAS}";

export default class Settings extends View {
  init(_props, cx) {
    const asked = props()?.section ?? askedSection();
    this.section = PACKAGE_SECTIONS.some((s) => s.id === asked) ? asked : PACKAGE_SECTIONS[0].id;
    this.handle = cx.focus_handle();
    this.handle.focus();
    packageInit(this, cx);
  }

  render(cx) {
    const t = theme();
    const herdrs = () => { closeOverlay(props()?.overlay); run("app.settings"); };
    const nav = v_flex().flex_none().w(190).h_full().p(10).gap(2).border_r(1).border_color(t.border)
      .child(div().px(10).pt(6).pb(12).text_size(16).font_semibold().text_color(t.foreground).child("Settings"))
      .children(PACKAGE_SECTIONS.map((s) => {
        const on = s.id === this.section;
        return h_flex().id(\`st-s-\${s.id}\`).gap(10).px(10).py(7).items_center().rounded(7).cursor_pointer()
          .bg(on ? t.raised : "#00000000").hover((st) => st.bg(t.raised))
          .on_click((_e, cx) => { this.section = s.id; this.handle.focus(); cx.notify(); })
          .child(svg(s.icon).size(15).text_color(on ? t.accent : t.dim))
          .child(div().flex_1().text_size(13.5).text_color(on ? t.foreground : t.muted).child(s.title));
      }))
      .child(div().flex_1())
      .child(div().id("st-herdr").px(12).py(5).rounded(7).border_1().border_color(t.border).bg(t.raised).cursor_pointer()
        .text_size(13).text_color(t.foreground).hover((s) => s.bg(t.hover)).on_click(herdrs).child("Open Herdr's Settings"));
    return h_flex().id("settings").track_focus(this.handle).w_full().h(620).min_h(0).items_start()
      .on_key_down((e, cx) => { if (e.key !== "escape") return; closeOverlay(props()?.overlay); cx.stop_propagation(); })
      .child(nav)
      .child(v_flex().flex_1().min_w(0).h_full()
        .child(div().flex_none().px(28).py(12).border_b(1).border_color(t.border).text_size(12.5).line_height("18px").text_color(t.dim)
          .child("Herdr's Settings changed in a way this copy can't follow yet, so here are only the package's settings."))
        .child(div().relative().flex_1().min_h(0).w_full()
          .child(div().id("st-body").size_full().overflow_y_scroll().child(div().px(28).py(22).child(packagePage(this))))
          .child(Scrollbar.vertical("st-body").mode("always").absolute().inset_0())));
  }
}
`;
}

// The text of ws-settings' main.js for Herdr's Settings source (null: there's none).
// meta: { version } (Herdr's, for the header). ok false: the fallback, and why.
export function buildSettings(source, meta = {}) {
  if (typeof source !== "string" || !source.trim()) {
    const why = `Herdr has no ${SOURCE}`;
    return { ok: false, why, text: header(meta, "(none found)", `Fallback: ${why}.`) + fallback() };
  }
  const from = `source ${hash(source)}`;
  const r = patch(source);
  if (r.ok) return { ok: true, why: null, text: header(meta, from, "Patches: stand-ins for what only Herdr's own Settings can import, icons by full path, Features, Agents and Experimental after Herdr's sections with a line between, a section asked through shared state, their pages, their init, Workspaces' updates under Herdr's Updates (and its dot), a list of sections that scrolls.") + r.text };
  return { ok: false, why: r.why, text: header(meta, from, `Fallback: ${r.why}.`) + fallback() };
}
