// The code a phone scans: a key that works once, where this Mac is, and how to know it's this Mac. And the check of the
// two keys a phone sends back. Nothing here writes a file: the code lives in the worker's memory alone.
//
//   HP2. + base64url of: end (4 bytes, seconds), port (2), the Mac's Tailscale IPv4 (4), the one-time key's seed (32),
//   the Mac's own ed25519 key (32), the account's name

import crypto from "node:crypto";

const long = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const field = (b) => Buffer.concat([long(b.length), Buffer.from(b)]);

export const newId = (kind) => kind + crypto.randomBytes(5).toString("hex"); // kind: "c" a code, "p" a phone

// A one-time key: its public half as authorized_keys has it, its seed for the code.
export function oneTimeKey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const seed = Buffer.from(privateKey.export({ format: "jwk" }).d, "base64url");
  const pub = Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url");
  return { seed, key: `ssh-ed25519 ${Buffer.concat([field("ssh-ed25519"), field(pub)]).toString("base64")}` };
}

// hostKey: the Mac's public key as its file has it ("ssh-ed25519 AAAA… comment").
export function codeText({ end, port, address, seed, hostKey, user }) {
  const ip = String(address).split(".").map(Number);
  if (ip.length !== 4 || ip.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) throw new Error("no Tailscale address");
  const [kind, body] = String(hostKey).trim().split(/\s+/), host = Buffer.from(body ?? "", "base64");
  if (kind !== "ssh-ed25519" || host.length !== 51) throw new Error("this Mac's own key can't be read");
  const head = Buffer.alloc(6);
  head.writeUInt32BE(Math.floor(end / 1000));
  head.writeUInt16BE(port, 4);
  return `HP2.${Buffer.concat([head, Buffer.from(ip), seed, host.subarray(-32), Buffer.from(user)]).toString("base64url")}`;
}

// A phone's P-256 key, written again from its checked bytes and never passed on as it came. Null: not one, or not a
// point on the curve.
export function p256(line) {
  const m = /^ecdsa-sha2-nistp256 ([A-Za-z0-9+/]+={0,2})$/.exec(typeof line === "string" && line.length < 400 ? line : "");
  if (!m) return null;
  const b = Buffer.from(m[1], "base64"), head = Buffer.concat([field("ecdsa-sha2-nistp256"), field("nistp256")]);
  if (b.length !== head.length + 69 || !b.subarray(0, head.length).equals(head) || b.readUInt32BE(head.length) !== 65 || b[head.length + 4] !== 4) return null;
  const x = b.subarray(-64, -32).toString("base64url"), y = b.subarray(-32).toString("base64url");
  try { crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x, y }, format: "jwk" }); } catch { return null; }
  return `ecdsa-sha2-nistp256 ${b.toString("base64")}`;
}
