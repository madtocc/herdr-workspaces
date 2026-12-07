// A theme colour at an alpha, as #rrggbbaa. Theme colours can be #rgb, #rrggbb or #rrggbbaa
// (a layout's "dim": "#ffffff80"), so `color + "26"` makes a ten-digit literal Herdr refuses and
// the view stops rendering (herdr-app#1840). A colour that already has an alpha keeps it,
// multiplied by the one asked for. Anything else (a name, rgb(…)) is returned as it came.
// The same file in ws-agents, ws-pane, ws-changes, ws-settings and ws-vault.
export function withAlpha(color, aa) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(color ?? ""));
  const want = parseInt(aa, 16);
  if (!m || !/^[0-9a-f]{2}$/i.test(String(aa)) || Number.isNaN(want)) return color;
  let hex = m[1];
  if (hex.length === 3) hex = hex.replace(/./g, (c) => c + c);
  const has = hex.length === 8 ? parseInt(hex.slice(6), 16) : 255;
  const out = Math.round((want * has) / 255);
  return `#${hex.slice(0, 6)}${out.toString(16).padStart(2, "0")}`;
}
