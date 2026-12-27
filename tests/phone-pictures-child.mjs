// A Mac's part that sends itself one picture in small parts, until the test ends it: phone-pictures-up.test.mjs.
import fs from "node:fs";
import crypto from "node:crypto";
import { PicPut } from "../mods/ws-switcher/phone/picput.js";
const [, , dir, phone, pic, file, n] = process.argv, b = fs.readFileSync(file), p = new PicPut({ dir, now: () => 1766480000000 }), sum = crypto.createHash("sha256").update(b).digest("hex");
let { pics: [{ have, whole }] } = await p.has(phone, "acme", { pics: [pic] });
while (!whole) {
  ({ have, whole } = await p.put(phone, "acme", { pic, kind: "png", size: b.length, sum, at: have, data: b.subarray(have, have + Number(n)).toString("base64") }));
  process.stdout.write(".");
}
