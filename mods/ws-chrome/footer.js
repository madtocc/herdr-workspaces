// The sidebar footer's rows as rules with no imports, so node can test them: which rows
// it shows, and what height to ask for its block (main.js: fitFooter()) so a row turned
// off leaves no hole.
//
// The layout file says how tall the footer is with every row shown (`sidebar-footer`'s px
// in layouts/<name>.json); this never decides that. With rows hidden the block is asked to
// be that less a row's height for each one, and with every row shown, that.

// Every row, top to bottom; `feature`: its add-on's key in Settings > Features (the row
// is shown while that's on). Presets, Settings and Add machine are always there. History,
// once the first row, opens from the tab bar's Views menu now. Vault (write-only secrets for
// agents) sits between Agent presets and Settings.
export const ROWS = [
  { id: "automations", feature: "automations" },
  { id: "presets" },
  { id: "vault", feature: "vault" },
  { id: "settings" },
  { id: "machine" },
];
export const ROW = 28; // a row's height, px (main.js draws them at this)
export const FOOTER = "sidebar-footer"; // the footer's block id in the layout
// Folded, the rows are one strip of icons: the strip's row plus the footer's padding
// (4 above, 8 below) and its top border.
export const FOLDED = ROW + 13;
// Open, a "Setup" header (its fold chevron at the right end) sits over the rows. The
// layout file's px is for the rows alone; the header's height is asked for on top of it.
export const HEAD = 26;

// The rows shown, by id, for `on(key)`: whether that add-on is on.
export const footerRows = (on) => ROWS.filter((r) => !r.feature || on(r.feature)).map((r) => r.id);

// The footer block's px in a layout file's text, or null: no such file, not JSON, no
// footer block, or one not sized in px (then the block is left alone).
export function footerPx(text) {
  let tree = null;
  try { tree = JSON.parse(String(text ?? "")); } catch { return null; }
  const find = (n) => {
    if (!n || typeof n !== "object") return null;
    if (n.id === FOOTER) return n;
    for (const c of Array.isArray(n.children) ? n.children : []) {
      const got = find(c);
      if (got) return got;
    }
    return null;
  };
  const px = find(tree)?.size?.px;
  return typeof px === "number" && px > 0 ? px : null;
}

// The px to ask for with `hidden` rows left out, from the file's px (null: leave it alone).
// Folded, the strip's height whatever is hidden: a hidden row's icon is left out of it.
// `header`: the open footer shows the Setup header (not in the rail), HEAD px more.
export const footerWant = (filePx, hidden, folded = false, header = false) =>
  (!filePx ? null : folded ? FOLDED : Math.max(ROW, filePx - ROW * Math.max(0, hidden)) + (header ? HEAD : 0));

// Spaces and Agents share the lists' room by weight, so the room a fold frees (or takes)
// would be split between them and the line between them would move. To keep it put, Spaces
// keeps its px and Agents takes the whole change. From Spaces' px as drawn (`spacesPx`, which
// ws-spaces shares), the change (`delta`, + when the footer shrinks) and the two weights:
// Agents' new weight, Spaces' left as it is (one resize, so no frame between two). Null when
// it can't be worked out; Agents never goes under `min`.
export function keepDivider(spacesPx, delta, spaces, agents, min = 90) {
  if (!(spacesPx > 0) || !(spaces > 0) || !(agents > 0) || !Number.isFinite(delta)) return null;
  const lists = (spacesPx * (spaces + agents)) / spaces;
  const after = lists + delta;
  const keep = Math.min(spacesPx, after - min);
  if (!(keep > 0)) return null;
  return Math.round(((spaces * (after - keep)) / keep) * 1e6) / 1e6;
}
