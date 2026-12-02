// prrulesdialog.js: the PR rules editor, a dialog of its own (ws-changes with props { dialog:
// "pr-rules", which, path, title, subtitle, starter }) that the Open a pull request dialog's picker
// opens over itself for Edit (or Create) <workspace> PR rules and Edit (or Create) global PR rules.
// The PR dialog stays open under it, as typed. The file is read from this dialog's own timer, a new
// one starts with the starter comment (prdrafter.js PR_STARTER_*), and Save writes only over the text
// read (writeTextFile's expected). Every close (Save, Cancel, Esc, ×, Cmd/Ctrl+W) sets shared
// "workspaces.pr.rules" ({ path, saved, owner, at }) and closes only this dialog: Herdr gives the
// keyboard to the PR dialog's frame, not its fields, so the PR dialog takes it back from the stamp
// (and reads its rules again when saved). The rules: prdrafter.js prRulesSpec, prRulesStart,
// prRulesDirty, prRulesCanSave, prRulesSeen. Write | Preview (mdpreview.js, as the PR dialog's
// Description) shows the rules as Markdown; a starter with nothing under its comment says so
// (prdrafter.js previewState).

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, TextareaState, Textarea } from "gpui-base";
import { theme, props, closeOverlay, setShared, readTextFile, writeTextFile, window, checking } from "herdr";
import { prRulesStart, prRulesDirty, prRulesCanSave, previewState } from "./prdrafter.js";
import { writePreviewToggle, markdownPreview } from "./mdpreview.js";
import { dropEnterBreak } from "./prdialog.js";

// The board's words for Esc and × with something typed (ws-board's ASK_AGAIN).
const ASK_AGAIN = { esc: "Press Esc again to close and drop what you typed.", x: "Click × again to close and drop what you typed." };
const message = (e) => String(e?.message ?? e);

export class PrRulesDialog {
  constructor(cx) {
    const p = props() ?? {};
    this.handle = cx.focus_handle();
    this.input = TextareaState.new({ rows: 14, placeholder: "Your rules for the pull requests Generate writes." });
    this.loading = true;
    this.disk = null; // the file as read (null: there's none yet), what Save writes over
    this.readError = null; // the file is there but couldn't be read: shown, and Save stays off
    this.saving = false;
    this.error = null;
    this.escAsked = false;
    this.mode = "write"; // "write" (the box) or "preview" (Markdown)
    this.mdSeq = 0; // the preview's id changes with its text
    this.input.on("change", (_e, cx) => { this.mdSeq++; this.escAsked = false; this.error = null; cx.notify(); });
    // ⌘/Ctrl+Enter in the box saves (a plain Enter is a line break).
    this.input.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(this.input); this.save(cx); });
    // The root has the keyboard while it reads (Esc works; the box isn't drawn yet, so nothing typed
    // can stand in for the file), the box once it holds the file.
    this.handle.focus();
    cx.timer.after(400, () => (this.loading || this.readError || this.mode === "preview" ? this.handle : this.input).focus());
    if (checking() || !p.path) { this.loading = false; return; }
    // Its own timer starts the reading, so it belongs to this dialog, not the picker that opened it.
    // No file is null; a file that can't be read (permissions, over 1 MiB, a folder) rejects.
    cx.timer.after(1, (cx) => cx.spawn(async (cx) => {
      const read = await readTextFile(p.path).then((text) => ({ text }), (e) => ({ error: message(e) }));
      this.loading = false;
      if (read.error != null) { this.readError = read.error; this.handle.focus(); cx.notify(); return; }
      this.disk = read.text ?? null;
      const start = prRulesStart(this.disk, p.starter);
      this.input.set_value(start.value);
      this.input.set_selected_range({ start: start.cursor, end: start.cursor });
      this.mdSeq++;
      if (this.mode === "write") this.input.focus();
      cx.notify();
    }));
  }

  dirty() {
    return !this.loading && !this.readError && prRulesDirty(this.input.value(), this.disk, props()?.starter);
  }

  // Write | Preview. The box isn't drawn in Preview, so the root takes the keyboard (Esc, ⌘W and
  // ⌘Enter still reach it); back in Write, the box has it again. (The PR dialog's setMode.)
  setMode(mode, cx) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.escAsked = false;
    if (mode === "preview") this.handle.focus();
    else this.input.focus();
    cx.notify();
  }

  // Every way it closes: the stamp first, so the PR dialog under it takes the keyboard back (and,
  // when saved, reads its rules again).
  finish(saved) {
    const p = props() ?? {};
    setShared("workspaces.pr.rules", { path: p.path ?? null, saved: Boolean(saved), owner: p.owner ?? null, at: Date.now() });
    closeOverlay(p.overlay);
  }

  // Esc and the × (via "esc" or "x"): at once when nothing typed would be lost, else the first asks
  // and the second closes. Nothing while it saves: it closes by itself when that's done.
  guardedClose(cx, via) {
    if (this.saving) return;
    if (this.dirty() && !this.escAsked) { this.escAsked = via; cx.notify(); return; }
    this.finish(false);
  }

  // Save: written only over the text read. When the file changed meanwhile (a terminal, Files), it
  // says so and holds what's typed; a second Save writes over the file as it is now.
  save(cx) {
    const p = props() ?? {};
    const value = this.input.value();
    if (!p.path || !prRulesCanSave({ loading: this.loading, saving: this.saving, readError: this.readError, value, disk: this.disk })) return;
    this.saving = true; this.error = null; this.escAsked = false;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(p.path, value, this.disk);
        this.saving = false;
        this.finish(true);
      } catch (e) {
        const again = await readTextFile(p.path).then((text) => ({ text: text ?? null }), () => null);
        const now = again?.text;
        if (again && now !== this.disk) {
          this.disk = now;
          this.error = now == null
            ? `${p.subtitle} was deleted meanwhile. Save to make it again with what's here.`
            : `${p.subtitle} changed meanwhile (in a terminal or Files). Save again to write over it with what's here.`;
        } else this.error = `Couldn't save ${p.subtitle}: ${message(e)}`;
      } finally {
        this.saving = false;
        cx.notify();
      }
    });
  }

  closeX(t, id, action) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => action(cx))
      .child(svg("mods/workspace-chrome/x.svg").size(14));
  }

  render(_cx) {
    const t = theme(), p = props() ?? {};
    const mac = window()?.platform === "macos";
    const value = this.input.value(), ready = !this.loading && !this.readError;
    const can = Boolean(p.path) && prRulesCanSave({ loading: this.loading, saving: this.saving, readError: this.readError, value, disk: this.disk });
    const frame = (el) => el.rounded(9).border_1().border_color(t.input).bg(t.background).text_color(t.foreground);
    // Both labels laid out unseen inside it: it keeps the wider one's width.
    const labels = ["Save", "Saving…"];
    const button = (id, text, primary, on, action, widths = []) => h_flex().id(id).h(32).px(14).flex_none().items_center().justify_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .text_size(12.5).font_medium().when(!on, (el) => el.opacity(0.5)).when(on, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)))
      .on_click((_e, cx) => { if (on) action(cx); })
      .child(v_flex().items_center().child(div().child(text))
        .children(widths.filter((w) => w !== text).map((w) => div().h(0).overflow_hidden().invisible().child(w))));
    const keyHint = this.loading ? `Reading ${p.subtitle ?? "PR.md"}…` : this.readError ? "" : `${mac ? "⌘" : "Ctrl+"}Enter saves`;
    const red = this.readError != null ? `Couldn't read ${p.subtitle ?? "PR.md"}: ${this.readError}` : this.error;
    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claimed here, so they
    // close this dialog only (the PR dialog under it stays).
    const onClose = (_e, cx) => { cx.stop_propagation(); this.guardedClose(cx, "esc"); };
    return v_flex().id("pr-rules-dialog").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => { if (this.escAsked) { this.escAsked = false; cx.notify(); } })
      .on_key_down((e, cx) => {
        // (Esc never arrives here.) Any other key takes the ask back.
        if (this.escAsked) { this.escAsked = false; cx.notify(); }
        if (e.key === "enter" && !e.is_held && (e.modifiers?.platform || e.modifiers?.control)) { this.save(cx); cx.stop_propagation(); }
      })
      .child(h_flex().gap(10).items_center()
        .child(div().flex_none().text_size(15).font_semibold().child(p.title ?? "PR rules"))
        .child(div().id("pr-rules-where").flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).tooltip(p.subtitle ?? "").child(p.subtitle ?? ""))
        .child(this.closeX(t, "pr-rules-close", (cx) => this.guardedClose(cx, "x"))))
      // The hint, then Write | Preview at the box's right edge (none on a read error; off while it reads).
      .child(h_flex().flex_none().pt(6).pb(8).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim)
          .child(this.disk == null && !this.loading && !this.readError ? "New: Save makes the file. Generate follows what you write under the comment." : "Generate follows what you write here; the comment isn't sent."))
        .when(!this.readError, (el) => el.child(writePreviewToggle({ t, idPrefix: "pr-rules", mode: this.mode, disabled: this.loading,
          onChange: (mode, cx) => this.setMode(mode, cx), tips: { write: "Edit the rules", preview: "The rules as Markdown" } }))))
      // The box only once it holds the file: nothing typed while it reads can stand in for it.
      .child(div().flex_1().min_h(0).child(ready && this.mode === "preview"
        ? markdownPreview({ t, id: `pr-rules-md-${this.mdSeq}`, scrollId: "pr-rules-preview", text: value, note: previewState(value, { commentNote: true }).note, box: frame })
        : frame(ready ? Textarea.new(this.input).size_full().p(8).text_size(12.5) : div().size_full())))
      .when(Boolean(red || this.escAsked), (el) => el.child(div().pt(8).text_size(11.5).text_color(this.escAsked ? t.working : t.blocked).child(this.escAsked ? ASK_AGAIN[this.escAsked] : red)))
      .child(h_flex().pt(14).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(keyHint))
        .child(button("pr-rules-cancel", "Cancel", false, !this.saving, () => this.finish(false)))
        .child(button("pr-rules-save", this.saving ? "Saving…" : "Save", true, can, (cx) => this.save(cx), labels)));
  }
}
