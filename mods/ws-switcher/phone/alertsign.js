// Signs for the alerts, with the key of the Google project out of Herdr's Secrets. A program of its own, so the key is
// never in the worker: herdr-ws-secret starts it, with a file that holds the key and is gone when this ends.
//
//   ALERT_KEY=<file> alertsign.js [--hours N]   { project, jwts: [text] }: N (1 to 72) signed requests for an access
//                                               token, each good for one hour and dated one hour after the last
//   ALERT_APP=<file> alertsign.js --app         { project, app, key, sender }: what the app's Firebase is made with
//
// An error is one word on stderr and an end with 1. No text of Node's and none of the file's is ever printed.

import fs from "node:fs";
import crypto from "node:crypto";

export const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
// Not the file's own token_uri: whoever could change that would get a signed request sent to them.
export const TOKENS = "https://oauth2.googleapis.com/token";
export const PACKAGE = "io.github.madtocc.herdrphone";
const PROJECT = /^[a-z][a-z0-9-]{3,62}$/;

class Word extends Error {}
const no = (word) => { throw new Word(word); };
const text = (x) => typeof x === "string" && x.length > 0 && x.length < 300 && !/[\s\x00-\x1f]/.test(x);

function json(file) {
  if (!file) no("no-file");
  try { return JSON.parse(fs.readFileSync(file, "utf8")) ?? {}; } catch { return no("not-json"); }
}

function sign(file, hours) {
  const { type, client_email: iss, private_key: key, project_id: project } = json(file);
  if (type !== "service_account" || !text(iss) || typeof key !== "string" || !PROJECT.test(project ?? "")) no("not-a-key");
  const part = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const now = Math.floor(Date.now() / 1000), jwts = [];
  for (let i = 0; i < hours; i++) {
    const iat = now + i * 3600;
    const body = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss, scope: SCOPE, aud: TOKENS, iat, exp: iat + 3600 })}`;
    try { jwts.push(`${body}.${crypto.sign("RSA-SHA256", Buffer.from(body), key).toString("base64url")}`); } catch { no("cannot-sign"); }
  }
  return { project, jwts };
}

function four(file) {
  const all = json(file), info = all.project_info ?? {};
  const one = Array.isArray(all.client) ? all.client.find((c) => c?.client_info?.android_client_info?.package_name === PACKAGE) : null;
  if (!one) no("not-the-app");
  const f = { project: info.project_id, app: one.client_info.mobilesdk_app_id, key: one.api_key?.[0]?.current_key, sender: info.project_number };
  if (!PROJECT.test(f.project ?? "") || !text(f.app) || !text(f.key) || !text(f.sender)) no("not-the-app");
  return f;
}

function main(args) {
  if (args.length === 1 && args[0] === "--app") return four(process.env.ALERT_APP);
  if (!args.length) return sign(process.env.ALERT_KEY, 1);
  const hours = args.length === 2 && args[0] === "--hours" && /^\d{1,2}$/.test(args[1]) ? Number(args[1]) : 0;
  return hours >= 1 && hours <= 72 ? sign(process.env.ALERT_KEY, hours) : no("usage");
}

try { process.stdout.write(`${JSON.stringify(main(process.argv.slice(2)))}\n`); }
catch (e) { process.stderr.write(`${e instanceof Word ? e.message : "failed"}\n`); process.exitCode = 1; }
