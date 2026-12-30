// The sound itself, run by play.js: osascript -l JavaScript player.js <file> <start second> <rate> <volume>
// <the pid it lives with> <state file>. It plays while the state file names its own pid, writes there where it is every
// half second, and ends when the pid it lives with (Herdr's) is gone. At the end of the file the state goes and the
// spec's place is 0 again. Pause, a jump and a speed change end it from outside and start another.
ObjC.import("AVFoundation");
ObjC.import("Foundation");
ObjC.bindFunction("kill", ["int", ["int", "int"]]);
ObjC.bindFunction("rename", ["int", ["char *", "char *"]]);

const CANT = "The episode can't be played";

function run(argv) {
  const [file, from, rate, volume, keeper, stateFile] = argv;
  const me = Number($.NSProcessInfo.processInfo.processIdentifier);
  const wait = (s) => $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(s));
  const read = () => {
    const text = $.NSString.stringWithContentsOfFileEncodingError(stateFile, $.NSUTF8StringEncoding, null);
    if (text.isNil()) return null;
    try { return JSON.parse(text.js); } catch (e) { return null; }
  };
  // Written beside and renamed, readable by the person alone.
  const write = (to, value) => {
    const tmp = to + "." + me, data = $(JSON.stringify(value, null, 1)).dataUsingEncoding($.NSUTF8StringEncoding);
    if ($.NSFileManager.defaultManager.createFileAtPathContentsAttributes(tmp, data, $({ NSFilePosixPermissions: 0o600 }))) $.rename(tmp, to);
  };
  // The command that started this writes the state with this pid right after.
  let first = read();
  for (let i = 0; i < 100 && first?.pid !== me; i++) { wait(0.02); first = read(); }
  // Only while the state is still this player's: one that was replaced never writes over the new one.
  const mine = () => { const s = read(); return s?.pid === me ? s : null; };
  const say = (more) => { const s = mine(); if (s) write(stateFile, { ...s, wrote: Date.now(), ...more }); return Boolean(s); };
  if (!mine()) return;

  const player = $.AVAudioPlayer.alloc.initWithContentsOfURLError($.NSURL.fileURLWithPath(file), null);
  if (player.isNil()) { say({ playing: false, error: CANT }); return; }
  player.volume = Number(volume);
  player.enableRate = true;
  player.prepareToPlay;
  player.rate = Number(rate);
  player.currentTime = Number(from);
  if (!player.play) { say({ playing: false, error: CANT }); return; }

  let last = Number(from);
  for (let tick = 0; ; tick++) {
    wait(0.5);
    if (!player.playing) break;
    last = player.currentTime;
    // Every second: Herdr is there still.
    if (tick % 2 === 1 && $.kill(Number(keeper), 0) !== 0) { say({ playing: false, at: last }); return; }
    if (!say({ playing: true, at: last })) return;
  }
  // It stopped by itself: at its end, or part of the way, where the file is broken.
  if (last + Number(rate) * 0.5 + 1 < player.duration) {
    say(last > Number(from) ? { playing: false, at: last } : { playing: false, error: CANT });
    return;
  }
  const s = mine();
  if (!s) return;
  write(stateFile.slice(0, stateFile.lastIndexOf("/")) + "/" + s.ws + "/" + s.id.replace("/", "__") + "/place.json", { at: 0, made_at: s.made_at });
  $.NSFileManager.defaultManager.removeItemAtPathError(stateFile, null);
}
