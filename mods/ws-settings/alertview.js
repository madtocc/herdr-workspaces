// The words and rules of Alerts (Settings, Phone), from what the Mac's part says in state.json as `alerts`. Pure.
import { clock, dateWords, daysAgo, listed, whenWords } from "./phonefacts.js";

export const APP_NAME = "io.github.madtocc.herdrphone";
export const APP_SECRET = "herdr-alerts-app", KEY_SECRET = "herdr-alerts-google";

export const HEAD = "Alerts", ROW = "Ring when something waits";
export const ABOUT_ON = "Your Android phone rings when something waits for you, with the app closed. iPhones stay silent for now.";
export const ABOUT_OFF = "Off. An Android phone can ring when something waits, with the app closed. iPhones stay silent for now.";
export const STEPS_HEAD = "Set up, once", SEALED = "Google carries each alert sealed: it can’t read a word of it.";
const ROW_OFF = "Off. Your phones don’t ring when something waits.", NO_PHONE_ON = "On, but no phone has alerts on.";

const TITLES = ["Make a free Google project", "Add the app to it", "Put its key into Herdr’s Secrets", "Ring your phone"];
const STEP_1 = "Google calls it a Firebase project. Any name. Switch off what it offers besides: Gemini, Analytics, the developer programme.";
const STEP_2 = "On the project’s first page, add an Android app with this name. Then download google-services.json, skip the rest, and put the file into Secrets as herdr-alerts-app, for every workspace, with Expires: never.";
const STEP_3 = "Behind the gear, in the project’s settings, on the page for service accounts: make a new private key. In Secrets, add it as herdr-alerts-google for every workspace, with From file… (pasting breaks it) and Expires: never. Then move both files to the Trash.";
const STEP_4 = "Turn alerts on in the app on your phone. Then send it a test.";

const APP_WRONG = "herdr-alerts-app has no app with that name. Add it in Firebase and save the new file there.";
const KEY_WRONG = "herdr-alerts-google isn’t a service account key. It’s the file under Service accounts.";
const TWO = "The two files are from different projects. Take both from the same one.";
const NO_ANDROID = "Add an Android phone, then turn alerts on in its app.";
const BROKEN = "What Herdr knew of your phones’ alerts couldn’t be read. Turn this on again, then alerts in the app on each phone.";
const KEEP = "Keep it as it is";
const scopedWords = (name) => `${name} is in Secrets for one workspace only. Herdr needs it for every workspace.`;
const mayNot = (phone) => `${phone} doesn’t let Herdr show alerts. Allow them in its settings.`;
const barred = (name) => `Secrets doesn’t let Herdr use ${name}. Set it to Standard, with HTTP & CLI and Allowed commands empty.`;

// What's in the way, for every phone: its title, its text, and whether Secrets is where it's mended.
const API = "Cloud Messaging is off in the project. Turn it on in the project’s settings, on the page for Cloud Messaging.";
export const TROUBLE = {
  key: { title: "The key is gone from Secrets", body: "Nothing rings until herdr-alerts-google is there again. What waits stays in Needs you, and rings once then.", secrets: true },
  denied: { title: "Google doesn’t take the key", body: "It was deleted or it’s wrong. Make a new one and replace herdr-alerts-google.", secrets: true },
  rules: { title: "Secrets doesn’t let Herdr use the key", body: "Set herdr-alerts-google there to Standard, with HTTP & CLI and Allowed commands empty.", secrets: true },
  google: { title: "Google hasn’t answered for a while", body: "Herdr keeps trying. What waits rings once Google answers." },
  api: { title: "Cloud Messaging is off in the project", body: "Turn it on in the project’s settings, on the page for Cloud Messaging.", test: true },
  keychain: { title: "macOS didn’t give out the key", body: "Unlock this Mac once. What waits rings then." },
  project: { title: "The two files are from different projects", body: "Take both from the same one.", secrets: true },
};

// The trouble as this setup has it: the Mac's word for a file that's gone, barred or wrong is the same for both secrets,
// and the drawn sentences name the key.
function troubleOf(why, s = {}) {
  if (why === "key" && s.app === "gone" && s.key !== "gone") return { ...TROUBLE.key, title: "The app’s file is gone from Secrets", body: TROUBLE.key.body.replace(KEY_SECRET, APP_SECRET) };
  if (why === "rules" && s.app === "rules" && s.key !== "rules") return { ...TROUBLE.rules, body: TROUBLE.rules.body.replace(KEY_SECRET, APP_SECRET) };
  if (why === "project" && s.app === "wrong") return { ...TROUBLE.project, title: "The app’s file is the wrong one", body: APP_WRONG };
  if (why === "denied" && s.key === "wrong") return { ...TROUBLE.denied, title: "The key’s file is the wrong one", body: KEY_WRONG }; // Google was never asked
  return TROUBLE[why] ?? null;
}

// Why a test didn't go out: what Google said, or where it was never asked, the trouble's own title or why not.
const OFF_HERE = "Off. Turn alerts on in the app on this phone.";
function refusal(why, phone, setup) {
  if (["key", "rules", "keychain", "project"].includes(why) || (why === "denied" && setup?.key === "wrong")) return `${troubleOf(why, setup).title}.`;
  const here = {
    off: OFF_HERE,
    setup: "Both files have to be in Herdr’s Secrets first.",
    changed: "The phone has just changed its alerts. Send it again.",
    removed: "That phone was removed.",
    emptied: "No phone can get in right now. The page Phone says why.",
    "phones-off": "Herdr on your phone is off.",
  }[why];
  if (here) return here;
  const said = {
    google: "Google doesn’t answer. Is this Mac online?",
    address: `Open the app on ${phone} once, then send it again.`,
    api: API,
    denied: "The key was deleted or it’s wrong. Make a new one and replace herdr-alerts-google.",
    size: "The alert was too big.",
  }[why];
  return said ? `Google didn’t take it: ${said}` : "Google didn’t take it.";
}

const FRESH_TEST = 60000; // a phone's row says a test just sent for this long
// "today at 9:41", "tomorrow at 9:41", "on 2 January": when a key with an end stops.
function endWords(at, now) {
  const n = -daysAgo(at, now);
  return n <= 0 ? `today at ${clock(at)}` : n === 1 ? `tomorrow at ${clock(at)}` : `on ${dateWords(at, now)}`;
}
const endsWords = (name, at, now) => `${name} ends ${endWords(at, now)}. Set Expires to never, or nothing rings after that.`;
// The sooner of the two ends, since it's the one that stops the ringing.
function soonest(s = {}, now) {
  const [first] = [[APP_SECRET, s.appEnds], [KEY_SECRET, s.keyEnds]].filter(([, at]) => at > now).sort((a, b) => a[1] - b[1]);
  return first ? endsWords(...first, now) : null;
}
const handed = (at, now) => (daysAgo(at, now) > 1 ? `on ${dateWords(at, now)}` : whenWords(at, now));

// The phones on the page Phone, each with its entry: the Mac's part has one only for a phone whose app said something of alerts.
function phonesOf(alerts, phones) {
  return listed(phones).map((p) => {
    const entry = alerts.phones?.[p.id] ?? null;
    return { id: p.id, name: p.name, android: p.kind === "android" || Boolean(entry), entry };
  });
}

// One open at a time: the first that isn't done. walk: how many steps were passed with "Done, next" since "Set up again",
// after which the secrets that are still there tick nothing by themselves; null otherwise.
function stepsOf(alerts, all, walk, now) {
  const s = alerts.setup ?? {}, app = s.app === "ok", key = s.key === "ok" && s.one === true, walked = walk !== null && walk !== undefined;
  const passed = (n, is) => (walked ? walk >= n && is : is);
  const done = [walked ? walk >= 1 : Boolean(alerts.step1) || (app && s.key === "ok"), passed(2, app), passed(3, key), Boolean(alerts.done)];
  const open = done.indexOf(false) + 1;
  const warns = [[], [], [], []];
  if (s.scoped?.includes("app")) warns[1].push(scopedWords(APP_SECRET));
  if (s.scoped?.includes("key")) warns[2].push(scopedWords(KEY_SECRET));
  if (s.app === "wrong") warns[1].push(APP_WRONG);
  if (s.app === "rules") warns[1].push(barred(APP_SECRET));
  if (s.key === "wrong") warns[2].push(KEY_WRONG);
  if (s.key === "rules") warns[2].push(barred(KEY_SECRET));
  if (s.one === false) warns[2].push(TWO);
  if (s.appEnds > now) warns[1].push(endsWords(APP_SECRET, s.appEnds, now));
  if (s.keyEnds > now) warns[2].push(endsWords(KEY_SECRET, s.keyEnds, now));
  // A phone whose settings forbid alerts never counts as one that has them on: without this, step 4 waits and says nothing.
  for (const p of all) if (p.android && p.entry?.may === false) warns[3].push(mayNot(p.name));

  const on = all.filter((p) => p.android && p.entry?.on), tried = alerts.test ? all.find((p) => p.id === alerts.test.phone && p.android) : null;
  const test = tried ? alerts.test : null, to = tried?.entry?.on ? tried : on[0] ?? null;
  const send = (label, primary) => ({ act: `test:${to.id}`, label, primary });
  let text = on.length ? `${to.name} has alerts on. Send it a test.` : all.some((p) => p.android) ? STEP_4 : NO_ANDROID;
  let buttons = to ? [send("Send a test alert", true)] : [];
  if (test?.ok) {
    text = `Handed to Google at ${clock(test.at)}. ${tried.name} should ring now.`;
    buttons = [{ act: "done", label: "It rang", primary: true }, ...(to ? [send("Send again", false)] : [])];
  } else if (test) warns[3].push(refusal(test.why, tried.name, s));

  const next = (n, is) => (walked && is ? [{ act: `next:${n}`, label: "Done, next" }] : []);
  const parts = [
    { text: STEP_1, buttons: [{ act: "firebase", label: "Open Firebase", primary: true }, { act: walked ? "next:1" : "step1", label: "Done, next" }] },
    { text: STEP_2, name: APP_NAME, buttons: [{ act: "secrets", label: "Open Secrets", primary: true }, { act: "copy", label: "Copy the name" }, ...next(2, app)] },
    { text: STEP_3, buttons: [{ act: "secrets", label: "Open Secrets", primary: true }, ...next(3, key)] },
    { text, buttons },
  ];
  return parts.map((p, i) => ({ n: i + 1, title: TITLES[i], done: done[i], open: i + 1 === open, warns: i === 3 && open !== 4 ? [] : warns[i],
    ...(i + 1 === open ? p : { text: null, buttons: [] }) }));
}

// A phone's line once everything is set up: { line, warn, test: whether it has "Send a test" }.
function phoneLine(p, alerts, trouble, now) {
  const e = p.entry, off = (line, warn = true) => ({ line, warn, test: false });
  if (!p.android) return off("No alerts on an iPhone yet.", false);
  if (!e) return off(OFF_HERE, false);
  if (e.may === false) return off("Off. The phone doesn’t let Herdr show alerts. Allow them in its settings.");
  if (e.refused === "address") return off("Off until the app on this phone is opened again: Google doesn’t know its address any more.");
  if (e.refused) return off("Off until the app on this phone is opened again: Google didn’t take the last alert.");
  if (!e.on) return off(OFF_HERE, false);
  const test = !trouble || trouble.test === true, t = alerts.test;
  if (t && t.phone === p.id && now - t.at < FRESH_TEST) {
    if (t.ok) return { line: `Test handed to Google at ${clock(t.at)}. It should ring now.`, warn: false, test };
    return { line: refusal(t.why, p.name, alerts.setup), warn: true, test };
  }
  if (e.held) return { line: "On. Its battery saving holds alerts back, so they can come late.", warn: true, test };
  return { line: e.last ? `On. Last handed to Google ${handed(e.last, now)}.` : "On. Nothing has rung yet.", warn: false, test };
}

// alerts: state.json's (null: a part from before this). phones: the book's. alive: whether the worker is there; without it
// nothing here is known. asked: what the page itself waits for, { on: the switch's asked state or null, walk }.
// -> { row, top, page }, all null when there's nothing to say.
export function alertsView({ now, alerts, phones, alive, asked = {} }) {
  if (!alerts || !alive) return { row: null, top: null, page: null };
  const all = phonesOf(alerts, phones), on = Boolean(alerts.on);
  const trouble = on && alerts.state === "trouble" ? troubleOf(alerts.why, alerts.setup) : null;
  const steps = on && !alerts.done ? stepsOf(alerts, all, asked.walk ?? null, now) : null;
  const ringing = all.filter((p) => p.android && p.entry?.on);
  const lost = on ? all.find((p) => p.android && p.entry?.refused === "address") : null;

  // As phone.js' rows that open a page take it: line is the quiet line, bad the amber one.
  const row = !on ? { line: ROW_OFF, bad: "" }
    : trouble ? { line: "", bad: `${trouble.title}.` }
    : steps && !(alerts.again && alerts.state === "on") ? { line: `Not set up yet: step ${steps.findIndex((s) => s.open) + 1} of 4.`, bad: "" }
    : { line: ringing.length ? `On for ${ringing.length > 1 ? `${ringing.length} phones` : ringing[0].name}.` : NO_PHONE_ON, bad: "" };
  const top = trouble ? { title: "Your phones can’t be rung", body: `${trouble.title}.` }
    : lost ? { title: `Alerts for ${lost.name} are off`, body: "Open the app there once." } : null;

  const shown = asked.on ?? on, page = { on: shown, about: shown ? ABOUT_ON : ABOUT_OFF, trouble: null, steps: null, phones: null, foot: null };
  if (alerts.broken && !shown) page.warn = BROKEN;
  if (!shown || !on) return { row, top, page };
  // What a step says already isn't said again above it: a wrong file under its step, a test refused for the same reason
  // under step 4, two projects under step 3, a secret Herdr may not use under its step.
  const at = steps?.find((s) => s.open);
  const said = steps?.some((s) => s.warns.includes(trouble?.body)) || (at?.n === 4 ? alerts.test && !alerts.test.ok && alerts.test.why === alerts.why
    : (alerts.why === "project" && at?.n === 3 && alerts.setup.one === false)
      || (alerts.why === "rules" && [alerts.setup.app, alerts.setup.key][at?.n - 2] === "rules"));
  if (trouble && !said) page.trouble = trouble;
  if (steps) {
    page.steps = steps;
    if (alerts.again) page.keep = KEEP;
    return { row, top, page };
  }
  const rows = all.map((p) => ({ id: p.id, name: p.name, ...phoneLine(p, alerts, trouble, now) }));
  const android = all.some((p) => p.android);
  page.phones = { rows, none: rows.length ? null : NO_ANDROID, caption: rows.length && !android ? NO_ANDROID : null };
  page.foot = { title: "Google project", about: `Its key is ${KEY_SECRET}, in Herdr’s Secrets.`, warn: soonest(alerts.setup, now) };
  return { row, top, page };
}
