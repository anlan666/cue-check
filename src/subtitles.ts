export interface Cue {
  index: number;
  identifier: string;
  start: number;
  end: number;
  text: string;
  settings: string;
}

export interface SubtitleDocument {
  format: "SRT" | "VTT";
  cues: Cue[];
  warnings: string[];
}

export class SubtitleError extends Error {}

export function parseTimestamp(value: string): number {
  const match = /^(?:(\d{1,3}):)?(\d{2}):(\d{2})[.,](\d{3})$/.exec(value);
  if (!match || Number(match[2]) > 59 || Number(match[3]) > 59) {
    throw new SubtitleError(`Invalid timestamp: ${value}`);
  }
  return ((Number(match[1] || 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 + Number(match[4]);
}

export function displayTime(ms: number): string {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor(ms / 60000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
}

export function parseSubtitles(input: string): SubtitleDocument {
  const normalized = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!normalized) throw new SubtitleError("This subtitle file is empty.");
  const format = /^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(normalized) ? "VTT" : "SRT";
  const blocks = normalized.split(/\n[ \t]*\n/);
  const cues: Cue[] = [];
  const warnings: string[] = [];
  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex++) {
    const block = blocks[blockIndex];
    if (format === "VTT" && (blockIndex === 0 || /^(NOTE(?:[ \t]|$)|STYLE$|REGION$)/m.test(block.split("\n")[0]))) continue;
    const lines = block.split("\n");
    const timingIndex = lines[0]?.includes("-->") ? 0 : 1;
    const timing = lines[timingIndex]?.match(/^\s*(\S+)\s+-->\s+(\S+)(?:[ \t]+(.*))?\s*$/);
    if (!timing) throw new SubtitleError(`Block ${blockIndex + 1}: missing or invalid cue timing.`);
    const start = parseTimestamp(timing[1]);
    const end = parseTimestamp(timing[2]);
    if (end <= start) throw new SubtitleError(`Block ${blockIndex + 1}: the end must be after the start.`);
    const text = lines.slice(timingIndex + 1).join("\n");
    if (!text.trim()) throw new SubtitleError(`Block ${blockIndex + 1}: the cue has no text.`);
    if (cues.length >= 20000) throw new SubtitleError("The file exceeds 20,000 cues.");
    if (cues.length && start < cues[cues.length - 1].start) warnings.push(`Cue ${cues.length + 1} is out of time order; comparison follows file order.`);
    cues.push({ index: cues.length + 1, identifier: timingIndex ? lines[0] : "", start, end, text, settings: timing[3]?.trim() || "" });
  }
  if (!cues.length) throw new SubtitleError("No subtitle cues were found.");
  return { format, cues, warnings };
}

export interface Change {
  kind: "edited" | "retimed" | "added" | "removed" | "settings";
  before?: Cue;
  after?: Cue;
  textChanged: boolean;
  timeChanged: boolean;
  settingsChanged: boolean;
}

export interface Comparison {
  changes: Change[];
  unchanged: number;
  warnings: string[];
  counts: { edited: number; retimed: number; added: number; removed: number; settings: number };
}

const anchorText = (cue: Cue) => cue.text.replace(/\s+/g, " ").trim();

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const left = Array.from(a.toLocaleLowerCase("en"));
  const right = Array.from(b.toLocaleLowerCase("en"));
  if (!left.length || !right.length) return 0;
  const grams = new Map<string, number>();
  for (let i = 0; i + 1 < left.length; i++) { const key = left[i] + left[i + 1]; grams.set(key, (grams.get(key) || 0) + 1); }
  let overlap = 0;
  for (let i = 0; i + 1 < right.length; i++) {
    const key = right[i] + right[i + 1];
    const count = grams.get(key) || 0;
    if (count) { overlap++; grams.set(key, count - 1); }
  }
  return (2 * overlap) / Math.max(1, left.length + right.length - 2);
}

function pairCost(a: Cue, b: Cue): number {
  const ta = anchorText(a), tb = anchorText(b);
  if (ta === tb) return 0.01 + Math.min(Math.abs(a.start - b.start), 60000) / 600000;
  const nearTime = Math.abs(a.start - b.start) <= 1000 && Math.min(a.end, b.end) > Math.max(a.start, b.start);
  const score = similarity(ta, tb);
  if (!nearTime && score < 0.25) return 2;
  return 0.5 + (1 - score) * 0.7 + Math.min(Math.abs(a.start - b.start) / 10000, 0.25);
}

// Unique text anchors plus a longest-increasing subsequence keep unchanged
// stretches stable after cue numbers change or insertions shift the file.
function anchors(before: Cue[], after: Cue[]): [number, number][] {
  const positions = (cues: Cue[]) => {
    const map = new Map<string, number[]>();
    cues.forEach((cue, i) => { const text = anchorText(cue); map.set(text, [...(map.get(text) || []), i]); });
    return map;
  };
  const a = positions(before), b = positions(after);
  const pairs: [number, number][] = [];
  for (const [text, indexes] of a) {
    const other = b.get(text);
    if (indexes.length === 1 && other?.length === 1) pairs.push([indexes[0], other[0]]);
  }
  pairs.sort((x, y) => x[0] - y[0]);
  const tails: number[] = [], tailIndexes: number[] = [], previous = new Int32Array(pairs.length).fill(-1);
  pairs.forEach((pair, i) => {
    let low = 0, high = tails.length;
    while (low < high) { const mid = (low + high) >>> 1; if (tails[mid] < pair[1]) low = mid + 1; else high = mid; }
    if (low) previous[i] = tailIndexes[low - 1];
    tails[low] = pair[1]; tailIndexes[low] = i;
  });
  const result: [number, number][] = [];
  let index = tailIndexes[tails.length - 1];
  while (index !== undefined && index >= 0) { result.push(pairs[index]); index = previous[index]; }
  return result.reverse();
}

type Aligned = { before?: Cue; after?: Cue };

function alignBlock(a: Cue[], b: Cue[], warnings: string[]): Aligned[] {
  if (!a.length) return b.map(after => ({ after }));
  if (!b.length) return a.map(before => ({ before }));
  const width = b.length + 1;
  if ((a.length + 1) * width > 500000) {
    warnings.push("A large rewritten section had no stable text anchors. It is conservatively shown as removals and additions; split/merge mapping is not inferred.");
    return [...a.map(before => ({ before })), ...b.map(after => ({ after }))];
  }
  const direction = new Uint8Array((a.length + 1) * width);
  let previous = Float64Array.from({ length: width }, (_, j) => j * 0.8);
  for (let j = 1; j < width; j++) direction[j] = 2;
  for (let i = 1; i <= a.length; i++) {
    const current = new Float64Array(width); current[0] = i * 0.8; direction[i * width] = 1;
    for (let j = 1; j < width; j++) {
      const pair = previous[j - 1] + pairCost(a[i - 1], b[j - 1]);
      const remove = previous[j] + 0.8, add = current[j - 1] + 0.8;
      if (pair <= remove && pair <= add) { current[j] = pair; direction[i * width + j] = 0; }
      else if (remove <= add) { current[j] = remove; direction[i * width + j] = 1; }
      else { current[j] = add; direction[i * width + j] = 2; }
    }
    previous = current;
  }
  const result: Aligned[] = [];
  let i = a.length, j = b.length;
  while (i || j) {
    const d = direction[i * width + j];
    if (d === 0) result.push({ before: a[--i], after: b[--j] });
    else if (d === 1) result.push({ before: a[--i] });
    else result.push({ after: b[--j] });
  }
  return result.reverse();
}

export function compareSubtitles(before: SubtitleDocument, after: SubtitleDocument): Comparison {
  const warnings = [...before.warnings, ...after.warnings];
  const aligned: Aligned[] = [];
  let ai = 0, bi = 0;
  for (const [a, b] of [...anchors(before.cues, after.cues), [before.cues.length, after.cues.length]]) {
    aligned.push(...alignBlock(before.cues.slice(ai, a), after.cues.slice(bi, b), warnings));
    if (a < before.cues.length) aligned.push({ before: before.cues[a], after: after.cues[b] });
    ai = a + 1; bi = b + 1;
  }
  const changes: Change[] = [];
  let unchanged = 0;
  const counts = { edited: 0, retimed: 0, added: 0, removed: 0, settings: 0 };
  for (const pair of aligned) {
    const { before: a, after: b } = pair;
    const textChanged = !!a && !!b && a.text !== b.text;
    const timeChanged = !!a && !!b && (a.start !== b.start || a.end !== b.end);
    const settingsChanged = !!a && !!b && a.settings !== b.settings;
    const kind = !a ? "added" : !b ? "removed" : textChanged ? "edited" : timeChanged ? "retimed" : settingsChanged ? "settings" : null;
    if (!kind) { unchanged++; continue; }
    counts[kind]++;
    changes.push({ kind, ...pair, textChanged, timeChanged, settingsChanged });
  }
  return { changes, unchanged, warnings, counts };
}
