import { compareSubtitles, parseSubtitles, type Comparison, type SubtitleDocument } from "./subtitles.js";

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export interface LocalInput { name: string; bytes: Uint8Array }
export interface InputDigest { name: string; bytes: number; sha256: string; format: string; cues: number }
export interface DeliveryManifest {
  schema: "cue-check/delivery-v1";
  algorithm: "cue-check-align/1";
  before: { sha256: string; bytes: number };
  after: { sha256: string; bytes: number };
  summary: Comparison["counts"] & { unchanged: number };
  warningCount: number;
}
export interface LocalReport {
  manifest: DeliveryManifest;
  manifestSha256: string;
  before: InputDigest;
  after: InputDigest;
  comparison: Comparison;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, val]) => `${JSON.stringify(key)}:${canonicalJson(val)}`).join(",")}}`;
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("Use HTTPS or localhost: this browser needs Web Crypto to calculate SHA-256.");
  const copy = new Uint8Array(bytes);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", copy))).map(x => x.toString(16).padStart(2, "0")).join("");
}

export async function digestInput(input: LocalInput): Promise<{ digest: InputDigest; document: SubtitleDocument }> {
  if (input.bytes.byteLength > MAX_FILE_BYTES) throw new Error(`${input.name}: the limit is 2 MiB per file.`);
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(input.bytes); }
  catch { throw new Error(`${input.name}: save the subtitle file as UTF-8 before comparing.`); }
  const document = parseSubtitles(text);
  return { document, digest: { name: input.name, bytes: input.bytes.length, sha256: await sha256(input.bytes), format: document.format, cues: document.cues.length } };
}

export async function createReport(before: LocalInput, after: LocalInput): Promise<LocalReport> {
  const [a, b] = await Promise.all([digestInput(before), digestInput(after)]);
  const comparison = compareSubtitles(a.document, b.document);
  const manifest: DeliveryManifest = {
    schema: "cue-check/delivery-v1", algorithm: "cue-check-align/1",
    before: { sha256: a.digest.sha256, bytes: a.digest.bytes }, after: { sha256: b.digest.sha256, bytes: b.digest.bytes },
    summary: { ...comparison.counts, unchanged: comparison.unchanged }, warningCount: comparison.warnings.length,
  };
  return { before: a.digest, after: b.digest, comparison, manifest, manifestSha256: await sha256(new TextEncoder().encode(canonicalJson(manifest))) };
}

export async function verifyManifest(manifest: DeliveryManifest, expected: string): Promise<boolean> {
  return /^[a-f0-9]{64}$/.test(expected) && await sha256(new TextEncoder().encode(canonicalJson(manifest))) === expected;
}
