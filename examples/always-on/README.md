# Always-on agent sources: an example

An always-on agent reads its sources through small read-only commands you approve. Each one speaks
version 1 of a tiny exchange: Herdr hands it one JSON object on standard input and it prints one JSON page.

```json
{"version":1,"source":"demo","cursor":"41","now":"2026-12-21T09:10:00-03:00","limit":20,"preview":false}
```

```json
{"version":1,"items":[{"id":"m42","thread":"demo-7","revision":1,"at":"2026-12-21T09:06:00-03:00","author":"teammate","text":"Build 5 is ready.","url":"https://example.org/demo/7/42"}],"next":"42","more":false}
```

- `cursor` is the position after the last page Herdr saved (`null` the first time). Herdr moves it only once that
  page's result is saved, so a failed run is simply asked again.
- Each item has an `id`, a `thread`, an integer `revision` (higher replaces an earlier one), a time with an offset, an
  `author`, short `text`, and one reference: an `https` `url` on an origin you approved, or a relative `path` (and
  `line`) inside a folder you approved. `more: true` must come with a new `next`.
- A page holds at most `limit` items and 64 KiB. A nonzero exit, a timeout (one minute) or an invalid page leaves the
  position where it was.

Two examples, with fictional data:

- `read-thread.mjs` reads `thread.jsonl`, a thread kept as JSON lines. Its cursor is the last id handed over.
- `read-checklist.mjs checklist.md` reads a markdown list of open items (`## project`, `- [ ] text (due …) (since …)`,
  closed ones under `## Closed lately` as `- [x] …`). It's a snapshot: its cursor is a hash of the file, so an
  unchanged list costs nothing, and a closed item comes back as a newer revision of the same id.

To try one, add it as a source on an agent's screen (Sources > Add source):

| Field | read-thread | read-checklist |
|---|---|---|
| Command | `node read-thread.mjs` | `node read-checklist.mjs checklist.md` |
| Folder | this folder | this folder |
| Link origins | `https://example.org` | (none) |
| Link folders | (none) | `.` |

Herdr shows exactly what it will run (the command, its folder, its scope, the script's and the interpreter's
identity, the secrets it binds by name) and runs nothing until you approve it. Changing the script, the command, the
folder or the scope needs a new approval. A source that needs a token binds it by name from Secrets
(`DEMO_TOKEN=demo-read`): the command gets it as a variable, Herdr never sees the value, and a renamed secret is
followed. Then Start trial: checks run on the watch's hours and the report says what would alert, without alerting.
