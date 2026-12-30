// always.js as the background runner loads it: with the runner's stand-in for "herdr".
import "../mods/ws-switcher/runner/register.js";
export const { AlwaysStore } = await import("../mods/ws-switcher/always.js");
export const { AssistWork } = await import("../mods/ws-switcher/assistwork.js");
export const { setShared } = await import("../mods/ws-switcher/runner/herdr.js");
