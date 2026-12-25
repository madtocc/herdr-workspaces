// Which networks this Mac is in, by what macOS's `scutil` prints, and whether one of them is the home network the person
// chose. Nothing here asks or writes anything.
//
// Addresses, masks and routers come from whoever runs the network, so nothing of them is copied: a range is worked out
// from numbers and written anew, and it counts only when all of it is private. A network is known by its router's address
// and hardware address together, because a café may have the same range and the same address for its router.

import net from "node:net";

export const PRIVATE = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"];
const ALL = 2 ** 32;
const TUNNEL = /^(utun|ipsec|ppp)/; // a VPN isn't a network here, Tailscale or another
// Hardware addresses that say nothing: none at all, and those that routers which stand in for each other share everywhere.
const SHARED = /^(00:00:5e:00:01:|00:00:0c:07:ac:|00:00:0c:9f:f|00:00:00:00:00:00|ff:ff:ff:ff:ff:ff)/;

const num = (a) => (net.isIPv4(a ?? "") ? a.split(".").reduce((n, x) => n * 256 + Number(x), 0) : null);
const dots = (n) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".");
const span = (range) => { const [a, bits] = range.split("/"), lo = num(a); return { lo, end: lo + 2 ** (32 - bits) }; };
const within = (lo, end, ranges) => ranges.some((r) => { const s = span(r); return lo >= s.lo && end <= s.end; });

// A range as it may stand in authorized_keys: its first address and 8 to 30 bits, all of it private.
export function isNet(range, ranges = PRIVATE) {
  const m = typeof range === "string" && /^([\d.]+)\/([89]|[12]\d|30)$/.exec(range);
  if (!m || num(m[1]) === null) return false;
  const { lo, end } = span(range);
  return lo % (end - lo) === 0 && within(lo, end, ranges);
}
// Whether an address is in a range, or in one of a from= list ("100.64.0.0/10,fd7a:115c:a1e0::/48").
export function inside(list, address) {
  const kind = net.isIP(address ?? "");
  if (!kind) return false;
  const all = new net.BlockList();
  for (const r of list.split(",")) {
    const [a, bits] = r.split("/"), k = net.isIP(a);
    if (k) all.addSubnet(a, Number(bits ?? (k === 6 ? 128 : 32)), `ipv${k}`);
  }
  return all.check(address, `ipv${kind}`);
}

const isName = (n) => typeof n === "string" && /^[A-Za-z0-9-]{1,63}\.local$/.test(n);
// home.json as it counts, or null: the switch is off, or what's there can't be used.
export function homeIn(j, ranges) {
  if (j?.v !== 1 || j.on !== true || !net.isIPv4(j.router ?? "") || !/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(j.hw) || !isNet(j.net, ranges) || !inside(j.net, j.at)) return null;
  return { v: 1, on: true, router: j.router, hw: j.hw, net: j.net, at: j.at, name: isName(j.name) ? j.name : null };
}

// What scutil printed, as Map name -> { field: text, or the texts of a list }. null: that's no answer of it.
function dictionaries(text) {
  const rows = String(text ?? "").trimEnd().split("\n"), all = new Map();
  if (rows.length < 2 || rows[0] !== "<dictionary> {" || rows.at(-1) !== "}") return null;
  let d = null, list = null, m;
  for (const l of rows) {
    if ((m = /^ {2}(\S+) : <dictionary> \{$/.exec(l))) all.set(m[1], d = Object.create(null));
    else if (l === "    }") list = null;
    else if (d && (m = /^ {4}(\w+) : <array> \{$/.exec(l))) d[m[1]] = list = [];
    else if (d && (m = /^ {4}(\w+) : (.*)$/.exec(l))) d[m[1]] = m[2];
    else if ((m = /^ {6}\d+ : (\S+)$/.exec(l))) list?.push(m[1]);
  }
  return all;
}

// The networks this Mac is in: { rows: [{ at, router, hw, net, why }], six }, the one macOS uses first and then in the
// order of the person's services. why: null when it can be the home network, else "public" or "router". six: it has an
// IPv6 address that reaches further than the next router. null: no answer.
export function readNetworks(text, ranges = PRIVATE) {
  const all = dictionaries(text);
  if (!all) return null;
  const rows = [];
  let six = false;
  for (const [key, d] of all) {
    const m = /^State:\/Network\/Service\/([^/]+)\/IPv([46])$/.exec(key), has = Array.isArray(d.Addresses) ? d.Addresses : [];
    if (!m || TUNNEL.test(d.InterfaceName)) continue;
    if (m[2] === "6") { if (has.some((a) => net.isIPv6(a) && !/^fe[89ab]/i.test(a))) six = true; continue; }
    // A row for each address, with its own mask: one more may lie in another network's range.
    for (const [i, a] of has.entries()) {
      const at = num(a);
      if (at === null || inside("169.254.0.0/16", a)) continue; // one the Mac gave itself, because nobody there gives out any
      const mask = num(Array.isArray(d.SubnetMasks) ? d.SubnetMasks[i] : null), size = ALL - (mask ?? ALL - 1), bits = 32 - Math.log2(size), whole = Number.isInteger(bits);
      const lo = whole ? at - (at % size) : 0, end = whole ? lo + size : ALL; // a mask with holes may mean anything
      const s = /^IPv4\.Router=([\d.]+);IPv4\.RouterHardwareAddress=((?:[0-9a-f]{2}:){5}[0-9a-f]{2})$/i.exec(d.NetworkSignature), known = s && num(s[1]) !== null;
      const row = { id: m[1], first: i === 0, at: a, router: known ? s[1] : null, hw: known ? s[2].toLowerCase() : null, lo, end, net: `${dots(lo)}/${bits}` };
      row.why = !within(at, at + 1, ranges) || (whole && bits <= 30 && !isNet(row.net, ranges)) ? "public" : !row.hw || SHARED.test(row.hw) || !isNet(row.net, ranges) ? "router" : null;
      rows.push(row);
    }
  }
  const same = (a, b) => a.router === b.router && a.hw === b.hw;
  // Two different networks with one range: who comes from it can't be told apart.
  const twice = rows.filter((a) => rows.some((b) => !same(a, b) && a.lo < b.end && b.lo < a.end));
  for (const r of twice) r.why ??= "router";
  const order = [all.get("State:/Network/Global/IPv4")?.PrimaryService, ...[all.get("Setup:/Network/Global/IPv4")?.ServiceOrder ?? []].flat()];
  const place = (r) => { const i = order.indexOf(r.id); return i < 0 ? order.length : i; };
  return { rows: rows.sort((a, b) => place(a) - place(b)), six };
}

// Only a service's first address can be home or be chosen. here: the row that is the home network, or null. pick: the one that could be chosen now. now: what the page is told of
// it, null in no network. sure: whether every network has said which one it is; right after joining one hasn't yet.
export function judge(found, home) {
  const rows = found?.rows ?? [], mine = home ? rows.filter((r) => r.first && !r.why && r.router === home.router && r.hw === home.hw) : [];
  const pick = rows.find((r) => r.first && !r.why) ?? null;
  const now = pick ? { router: pick.router, why: null } : rows.length ? { router: null, why: rows[0].why } : found?.six ? { router: null, why: "ipv6" } : null;
  return { here: mine.find((r) => r.at === home.at) ?? mine[0] ?? null, pick, now, sure: rows.length > 0 && rows.every((r) => r.hw) };
}
