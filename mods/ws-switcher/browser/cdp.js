// A small Chrome DevTools Protocol client for herdr-ws-browser: an RFC 6455 WebSocket written on
// node:net (so it reaches a Unix socket as well as a TCP port, the same on Node 20 and 22, with no
// warning and no dependency), and CDP's request, answer and event traffic on top of it.
import net from "node:net";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

// One frame to send. A client's frames are always masked (RFC 6455 5.3).
export function encodeFrame(opcode, payload, { mask = true, fin = true } = {}) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload || "");
  const len = data.length;
  let head;
  if (len < 126) {
    head = Buffer.alloc(2);
    head[1] = len;
  } else if (len < 65536) {
    head = Buffer.alloc(4);
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  head[0] = (fin ? 0x80 : 0) | opcode;
  if (!mask) return Buffer.concat([head, data]);
  head[1] |= 0x80;
  const key = crypto.randomBytes(4);
  const body = Buffer.alloc(len);
  for (let i = 0; i < len; i++) body[i] = data[i] ^ key[i & 3];
  return Buffer.concat([head, key, body]);
}

// Reads frames out of a byte stream that may cut them anywhere. push() returns the whole
// messages it completed: { opcode, data } (text and binary joined across continuations;
// control frames come out on their own, in between).
export class FrameParser {
  constructor({ maxMessage = 256 * 1024 * 1024 } = {}) {
    this.buf = Buffer.alloc(0);
    this.parts = [];
    this.partOp = 0;
    this.maxMessage = maxMessage;
  }

  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    for (;;) {
      const b = this.buf;
      if (b.length < 2) break;
      const fin = (b[0] & 0x80) !== 0;
      const opcode = b[0] & 0x0f;
      const masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (b.length < 4) break;
        len = b.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (b.length < 10) break;
        const big = b.readBigUInt64BE(2);
        if (big > BigInt(this.maxMessage)) throw new Error("websocket frame too large");
        len = Number(big);
        off = 10;
      }
      if (len > this.maxMessage) throw new Error("websocket frame too large");
      const keyAt = off;
      if (masked) off += 4;
      if (b.length < off + len) break;
      let data = b.subarray(off, off + len);
      if (masked) {
        const key = b.subarray(keyAt, keyAt + 4);
        const copy = Buffer.alloc(len);
        for (let i = 0; i < len; i++) copy[i] = data[i] ^ key[i & 3];
        data = copy;
      } else {
        data = Buffer.from(data);
      }
      this.buf = b.subarray(off + len);
      if (opcode >= 0x8) {
        out.push({ opcode, data });
        continue;
      }
      if (opcode !== 0) {
        this.parts = [];
        this.partOp = opcode;
      }
      this.parts.push(data);
      if (fin) {
        out.push({ opcode: this.partOp, data: this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts) });
        this.parts = [];
      }
    }
    return out;
  }
}

export function acceptFor(key) {
  return crypto.createHash("sha1").update(key + GUID).digest("base64");
}

// A WebSocket to `target`: { path } (a Unix socket) or { host, port }. Emits "message" (text),
// "close". send(text), close().
export class WsClient extends EventEmitter {
  static connect(target, { timeoutMs = 10000, resource = "/" } = {}) {
    return new Promise((resolve, reject) => {
      const sock = target.path ? net.connect({ path: target.path }) : net.connect({ host: target.host || "127.0.0.1", port: target.port });
      const key = crypto.randomBytes(16).toString("base64");
      let head = Buffer.alloc(0);
      let done = false;
      const timer = setTimeout(() => finish(new Error("the browser's websocket didn't answer in time")), timeoutMs);
      function finish(err, ws) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        sock.off("data", onData);
        if (err) {
          sock.destroy();
          reject(err);
        } else resolve(ws);
      }
      function onData(chunk) {
        head = Buffer.concat([head, chunk]);
        const end = head.indexOf("\r\n\r\n");
        if (end < 0) {
          if (head.length > 65536) finish(new Error("the browser's websocket answered with something else"));
          return;
        }
        const lines = head.subarray(0, end).toString("latin1").split("\r\n");
        const status = /^HTTP\/1\.1 (\d{3})/.exec(lines[0]);
        if (!status || status[1] !== "101") return finish(new Error(`the browser refused the websocket (${lines[0] || "no answer"})`));
        const accept = lines.find((l) => /^sec-websocket-accept:/i.test(l));
        if (!accept || accept.split(":")[1].trim() !== acceptFor(key)) return finish(new Error("the browser's websocket answer didn't match"));
        const ws = new WsClient(sock);
        finish(null, ws);
        const rest = head.subarray(end + 4);
        if (rest.length) ws._onData(rest);
      }
      sock.on("data", onData);
      sock.once("error", (err) => finish(err));
      sock.once("close", () => finish(new Error("the browser closed the websocket before it opened")));
      sock.once("connect", () => {
        const host = target.path ? "localhost" : `${target.host || "127.0.0.1"}:${target.port}`;
        sock.write(
          `GET ${resource} HTTP/1.1\r\nHost: ${host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
            `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
        );
      });
    });
  }

  constructor(sock) {
    super();
    this.sock = sock;
    this.parser = new FrameParser();
    this.closed = false;
    sock.on("data", (c) => this._onData(c));
    sock.on("close", () => this._closed());
    sock.on("error", () => this._closed());
  }

  _onData(chunk) {
    let msgs;
    try {
      msgs = this.parser.push(chunk);
    } catch {
      this.sock.destroy();
      return;
    }
    for (const m of msgs) {
      if (m.opcode === 0x1 || m.opcode === 0x2) this.emit("message", m.data.toString("utf8"));
      else if (m.opcode === 0x9) this._write(0xa, m.data);
      else if (m.opcode === 0x8) {
        this._write(0x8, m.data.subarray(0, 2));
        this.sock.end();
      }
    }
  }

  _write(op, data) {
    if (this.closed || this.sock.destroyed) return false;
    this.sock.write(encodeFrame(op, data));
    return true;
  }

  _closed() {
    if (this.closed) return;
    this.closed = true;
    this.emit("close");
  }

  send(text) {
    if (!this._write(0x1, Buffer.from(text, "utf8"))) throw new Error("the browser's connection is closed");
  }

  // A close frame, then the socket ends; destroyed after a second if the other side doesn't.
  close() {
    if (this.closed) return;
    const code = Buffer.alloc(2);
    code.writeUInt16BE(1000, 0);
    this._write(0x8, code);
    this.sock.end();
    setTimeout(() => this.sock.destroy(), 1000).unref();
  }
}

export class CdpError extends Error {
  constructor(method, error) {
    super(`${method}: ${error && error.message ? error.message : "failed"}`);
    this.method = method;
    this.cdp = error;
  }
}

// CDP over a WsClient. send(method, params, { sessionId, timeoutMs }) resolves with the result;
// on(event, fn) gets (params, sessionId).
export class CdpClient extends EventEmitter {
  static async connect(target, opts = {}) {
    return new CdpClient(await WsClient.connect(target, opts));
  }

  constructor(ws) {
    super();
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
    ws.on("message", (text) => this._onMessage(text));
    ws.on("close", () => {
      this.closed = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error("the browser's connection closed"));
      }
      this.pending.clear();
      this.emit("disconnect");
    });
  }

  _onMessage(text) {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new CdpError(p.method, msg.error));
      else p.resolve(msg.result || {});
    } else if (msg.method) {
      this.emit(msg.method, msg.params || {}, msg.sessionId);
      this.emit("*", msg.method, msg.params || {}, msg.sessionId);
    }
  }

  send(method, params = {}, { sessionId, timeoutMs = 30000 } = {}) {
    if (this.closed) return Promise.reject(new Error("the browser's connection is closed"));
    const id = this.nextId++;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        const err = new Error(`${method} took longer than ${Math.round(timeoutMs / 1000)}s`);
        err.timeout = true;
        reject(err);
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      try {
        this.ws.send(JSON.stringify(msg));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  // The next `event` (for this session) that passes `test`, or a timeout.
  waitFor(event, { sessionId, test = () => true, timeoutMs = 30000 } = {}) {
    return new Promise((resolve, reject) => {
      const on = (params, sid) => {
        if (sessionId && sid && sid !== sessionId) return;
        if (!test(params)) return;
        cleanup();
        resolve(params);
      };
      const gone = () => {
        cleanup();
        reject(new Error("the browser's connection closed"));
      };
      const timer = setTimeout(() => {
        cleanup();
        const err = new Error(`no ${event} within ${Math.round(timeoutMs / 1000)}s`);
        err.timeout = true;
        reject(err);
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        this.off(event, on);
        this.off("disconnect", gone);
      };
      this.on(event, on);
      this.on("disconnect", gone);
    });
  }

  close() {
    this.ws.close();
  }
}
