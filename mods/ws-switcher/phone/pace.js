// How much of a picture may be on its way to a phone. What has left can't be taken back when a workspace is switched off,
// and on a slow line it arrives long after that. So it's what the phone takes in about a second and a half, measured by
// how long a mark needs to come back, and never more than 128 KB: a fast line may turn slow at any moment.

export const FULL = 256 * 1024;  // what the engine sends before it's told that the phone has it
const MOST = 128 * 1024;         // 4 seconds at 30 KB a second
const LEAST = 48 * 1024;
const ENOUGH = 16 * 1024;        // less than this on its way says nothing about how fast a line is
const AHEAD = 1500, SLOW = 1000; // ms

export class Pace {
  constructor() { this.most = MOST; }
  room() { return this.most; }
  // A mark came back after ms, and `bytes` were on their way when it left, up to it.
  heard(bytes, ms) {
    const could = Math.round(bytes / Math.max(1, ms) * AHEAD);
    if (could > this.most) this.most = Math.min(MOST, could);
    else if (ms > SLOW && bytes >= ENOUGH) this.most = Math.max(LEAST, could);
  }
}
