// The thread that finds the colours of a text for colours.js, so a large or a hopeless one never holds up the program that
// asked: only here is highlight.js loaded, and the whole thread can be ended. One text in, its colours out.

import { parentPort } from "node:worker_threads";
import hljs from "./highlight.js";
import { colorsOf } from "./colours.js";

parentPort.on("message", ({ text, language }) => parentPort.postMessage(colorsOf(hljs, text, language)));
