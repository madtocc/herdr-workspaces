// One version of a file in a short word: its size, when it was last written to the nanosecond, and which file it is. Another
// word: another version, or another file at the same path. stat: with { bigint: true }, of the opened file. No imports.
export const markOf = (stat) => [stat.size, stat.mtimeNs, stat.ino].map((n) => BigInt(n).toString(36)).join(".");
