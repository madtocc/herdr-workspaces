// A stand-in for `claude` in a one-time read: it starts as claude does (the line that says which connectors and tools there are)
// and then calls the run's read tools and gets their answers as claude.ai's Slack and Calendar connectors word them. What there
// is to find is in $HOME/claude.json; every tool it "called" goes to $HOME/claude.log. No account is ever read.
import fs from "node:fs";
import { CONNECTOR_SERVER, TOOL_PREFIX, READ_TOOLS } from "../mods/ws-switcher/connfacts.js";

const HOME = process.env.HOME, argv = process.argv.slice(2);
const of = (flag) => { const i = argv.indexOf(flag); return i < 0 ? null : argv[i + 1]; };
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const world = JSON.parse(fs.readFileSync(`${HOME}/claude.json`, "utf8"));
const all = (service) => [...new Set(Object.values(READ_TOOLS[service]).flat())].map((t) => TOOL_PREFIX[service] + t);

const allowed = of("--allowedTools")?.split(",");
const services = ["slack", "googlecalendar"];
if (!allowed) {
  // The probe: every connector the account has, and all they offer. Claude is stopped right after.
  out({ type: "system", subtype: "init", mcp_servers: services.map((s) => ({ name: CONNECTOR_SERVER[s], status: "connected" })), tools: services.flatMap(all) });
  process.exit(0);
}
const service = services.find((s) => allowed[0].startsWith(TOOL_PREFIX[s]));
const task = JSON.parse(of("-p").split("Task (JSON, exact):\n")[1]);
out({ type: "system", subtype: "init", mcp_servers: [{ name: CONNECTOR_SERVER[service], status: "connected" }], tools: [...allowed, "StructuredOutput"] });

let n = 0;
function call(name, input, answer) {
  const id = `t${++n}`;
  fs.appendFileSync(`${HOME}/claude.log`, `${JSON.stringify({ tool: name, input })}\n`);
  out({ type: "assistant", message: { content: [{ type: "tool_use", id, name: TOOL_PREFIX[service] + name, input }] } });
  out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }] }] } });
}
const results = (list) => (list.length ? [`## Channels (${list.length} results)`, ...list.map((c, i) => `### Result ${i + 1} of ${list.length}\nName: #${c.name}\nChannel Type: public_channel\nPermalink: https://acme.slack.com/archives/${c.id}`)].join("\n") : "No results found.");

function slack() {
  const w = world.slack, me = { user: "U0ANN00001", userName: "ann", teamName: "Acme" };
  call("slack_read_user_profile", {}, `User ID: ${me.user}\nDisplay Name: ann\nOrganization Name: Acme`);
  if (task.op === "browse") {
    const query = task.channels.args.natural_language_query;
    call("slack_search_channels", task.channels.args, { results: results(w.channels.filter((c) => c.name.includes(query))) });
    call("slack_search_users", task.people.args, { results: "No results found." });
    return { me };
  }
  const { channel_id: channel } = task.channel.args, said = w.said[channel] ?? [];
  call("slack_read_channel", task.channel.args, { messages: said.map(([ts, text]) => `=== Message from Ben (U0BEN00001) at 2026-12-21 10:00:00 ===\nMessage TS: ${ts}\n> ${text}`).join("\n") });
  return { me, messages: said.map(([ts, text]) => ({ channel, ts, user: "U0BEN00001", author: "Ben", text })), more: false };
}
function calendar() {
  const w = world.calendar, me = { primary: "ann@example.com", timeZone: "UTC" };
  call("list_events", task.identity.args, { summary: me.primary, timeZone: me.timeZone, events: [] });
  if (task.op === "browse") {
    call("list_calendars", task.calendars.args, { calendars: w.calendars.map((c) => ({ id: c.id, summary: c.name, timeZone: "UTC" })) });
    return { me, calendars: w.calendars.map((c) => ({ id: c.id, name: c.name, timeZone: "UTC" })) };
  }
  const calendars = [], events = [];
  for (const { args } of task.calendars) {
    const own = w.events[args.calendarId] ?? [];
    call("list_events", args, { summary: "Team", timeZone: "UTC", accessRole: "owner", events: own.map((e) => ({ id: e.id, summary: e.title, status: "confirmed", start: { dateTime: e.start }, end: { dateTime: e.end }, updated: e.start })) });
    calendars.push({ calendar: args.calendarId, timeZone: "UTC", accessRole: "owner" });
    events.push(...own.map((e) => ({ calendar: args.calendarId, id: e.id, status: "confirmed", start: e.start, end: e.end, updated: e.start, title: e.title })));
  }
  return { me, calendars, events };
}

const structured = service === "slack" ? slack() : calendar();
out({ type: "result", subtype: "success", is_error: false, structured_output: structured, usage: { input_tokens: 10, output_tokens: 10 }, total_cost_usd: 0.001, num_turns: n + 1, modelUsage: { "claude-haiku": {} } });
