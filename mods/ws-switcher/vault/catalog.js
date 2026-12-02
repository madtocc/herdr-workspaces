// herdr-ws-agent's "Available secrets": node vault/catalog.js <workspace id> prints the section an
// agent starting in that workspace gets (vaultfacts.js agentCatalog), or nothing.
//
// It reads two files and nothing else: ~/.herdr/settings.jsonc (Secrets off in Settings > Features,
// "features": { "vault": false }, says nothing) and the vault's meta.json (HERDR_VAULT_DIR, else
// ~/.herdr/vault), which holds every secret's metadata and never a value. No key, no Keychain, no
// broker, no standard.enc. Whatever goes wrong (no Node module, no file, a broken one) prints
// nothing and exits 0, so an agent always starts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseMeta, agentCatalog } from "../vaultfacts.js";
import { parseSettings, featureOn } from "../settingsfacts.js";

// The section from the two files' text (null: not there), or "".
export function catalogFor({ settingsText = null, metaText = null, ws = null, now = Date.now() } = {}) {
  if (!featureOn(parseSettings(settingsText), "vault")) return "";
  const m = parseMeta(metaText);
  if (m.error) return "";
  return agentCatalog(m.entries, ws, now);
}

function read(file) {
  try { return fs.readFileSync(file, "utf8"); } catch { return null; }
}

// Run as a script (not imported by a test): its path as the file system has it (/tmp is a link on macOS).
function isMain() {
  try { return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href; } catch { return false; }
}

if (isMain()) {
  try {
    const home = os.homedir();
    const dir = process.env.HERDR_VAULT_DIR ? path.resolve(process.env.HERDR_VAULT_DIR) : path.join(home, ".herdr", "vault");
    const text = catalogFor({
      settingsText: read(path.join(home, ".herdr", "settings.jsonc")),
      metaText: read(path.join(dir, "meta.json")),
      ws: process.argv[2] || null,
    });
    if (text) process.stdout.write(text + "\n");
  } catch { /* nothing to tell */ }
}
