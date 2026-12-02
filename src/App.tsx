import { useRef, useState } from "react";
import { createReport, canonicalJson, type LocalInput, type LocalReport } from "./report.js";
import { displayTime, type Change } from "./subtitles.js";
import { AFTER_SAMPLE, BEFORE_SAMPLE } from "./samples.js";
import { anchorManifest, confirmAnchor, connectWallet, MEMO_PREFIX, TESTNET_CHAIN, TESTNET_TX_LOOKUP, type ConfirmedAnchor } from "./qore.js";
import type { QorexSignAndBroadcastResult } from "@qorechain/qorex-types";
import "./styles.css";

type ReceiptState = { manifestSha256: string; wallet: QorexSignAndBroadcastResult; confirmed?: ConfirmedAnchor; sender: string };
const labels = { edited: "Text edited", retimed: "Timing changed", added: "Cue added", removed: "Cue removed", settings: "Settings changed" };
const shortHash = (hash: string) => `${hash.slice(0, 12)}…${hash.slice(-8)}`;
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function CueView({ cue, missing }: { cue?: Change["before"]; missing: string }) {
  return cue ? <div><div className="cue-time">#{cue.index} · {displayTime(cue.start)} → {displayTime(cue.end)}</div><p className="cue-text">{cue.text}</p>{cue.settings && <code className="settings">{cue.settings}</code>}</div> : <div className="missing">{missing}</div>;
}

export function App(): JSX.Element {
  const [before, setBefore] = useState<LocalInput | null>(null), [after, setAfter] = useState<LocalInput | null>(null);
  const [report, setReport] = useState<LocalReport | null>(null), [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState(false), [walletBusy, setWalletBusy] = useState(false);
  const [error, setError] = useState(""), [address, setAddress] = useState("");
  const [receipt, setReceipt] = useState<ReceiptState | null>(null), [consent, setConsent] = useState(false), [notice, setNotice] = useState("");
  const generation = useRef(0), fileInputs = useRef<HTMLInputElement[]>([]), fileReads = useRef({ before: 0, after: 0 });

  function invalidate() { generation.current++; setReport(null); setReceipt(null); setConsent(false); setError(""); setNotice(""); }
  async function choose(file: File | undefined, side: "before" | "after") {
    if (!file) return; invalidate(); const current = ++fileReads.current[side];
    if (side === "before") setBefore(null); else setAfter(null);
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("Choose a file no larger than 2 MiB.");
      const input = { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
      if (current !== fileReads.current[side]) return;
      if (side === "before") setBefore(input); else setAfter(input);
    } catch (err) { setError((err as Error).message); }
  }
  async function compare(a = before, b = after) {
    if (!a || !b) return; const current = ++generation.current;
    setBusy(true); setReport(null); setReceipt(null); setConsent(false); setError(""); setNotice("");
    try { const next = await createReport(a, b); if (current === generation.current) { setReport(next); setFilter("all"); } }
    catch (err) { if (current === generation.current) setError((err as Error).message); }
    finally { if (current === generation.current) setBusy(false); }
  }
  function sample() {
    fileReads.current.before++; fileReads.current.after++;
    const a = { name: "lantern-before.srt", bytes: new TextEncoder().encode(BEFORE_SAMPLE) }, b = { name: "lantern-after.vtt", bytes: new TextEncoder().encode(AFTER_SAMPLE) };
    setBefore(a); setAfter(b); fileInputs.current.forEach(input => { if (input) input.value = ""; }); void compare(a, b);
  }
  async function connect() {
    setWalletBusy(true); setError("");
    try { setAddress(await connectWallet()); } catch (err) { setError((err as Error).message); } finally { setWalletBusy(false); }
  }
  async function anchor() {
    if (!report || !address || !consent || receipt) return;
    const snapshot = report, current = generation.current; setWalletBusy(true); setError(""); setNotice("");
    try {
      const result = await anchorManifest(address, snapshot.manifestSha256); if (current !== generation.current) return;
      const state: ReceiptState = { manifestSha256: snapshot.manifestSha256, wallet: result, sender: address }; setReceipt(state);
      try { const confirmed = await confirmAnchor(result.txHash, snapshot.manifestSha256, address); if (current === generation.current) setReceipt({ ...state, confirmed }); }
      catch (err) { if (current === generation.current) setNotice(`Broadcast returned. On-chain verification is incomplete: ${(err as Error).message} Use Check receipt after the next block.`); }
    } catch (err) { if (current === generation.current) setError((err as Error).message); } finally { setWalletBusy(false); }
  }
  async function checkReceipt() {
    if (!receipt) return; const current = generation.current; setWalletBusy(true); setNotice("");
    try { const confirmed = await confirmAnchor(receipt.wallet.txHash, receipt.manifestSha256, receipt.sender); if (current === generation.current) setReceipt({ ...receipt, confirmed }); }
    catch (err) { if (current === generation.current) setNotice((err as Error).message); } finally { setWalletBusy(false); }
  }
  const visible = report?.comparison.changes.filter(change => filter === "all" || change.kind === filter) || [], total = report?.comparison.changes.length || 0;
  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-icon">▰</span> Cue Check</a><div className="network"><span /> QoreChain Testnet</div><button className="wallet-button" onClick={() => void connect()} disabled={walletBusy}>{address ? `${address.slice(0, 8)}…${address.slice(-5)}` : "Connect QoreX"}</button></header>
    <main><section className="intro"><div><p className="eyebrow">A CLEARER SUBTITLE HANDOFF</p><h1>Show exactly<br />what changed.</h1><p className="intro-copy">Compare two subtitle versions. Review the edits.<br className="desktop-break" /> Deliver a report with a verifiable fingerprint.</p></div><div className="privacy-card"><span className="privacy-icon">↳</span><strong>Your subtitles stay here.</strong><p>Files are read in your browser. Only the delivery manifest's SHA-256 hash can go on chain, after you approve.</p><span className="privacy-label">LOCAL FILES · NO ACCOUNT TO COMPARE</span></div></section>
      <section className="workbench" aria-label="Subtitle comparison"><div className="section-top"><div><p className="eyebrow">01 / COMPARE VERSIONS</p><h2>From first cut to final delivery.</h2></div><button className="text-button" onClick={sample} disabled={busy || walletBusy}>Try original demo ↗</button></div>
        <div className="upload-grid">{(["before", "after"] as const).map((side, i) => { const input = side === "before" ? before : after; return <label key={side} className={`upload-card ${input ? "selected" : ""}`}><div className="upload-meta"><span>{side === "before" ? "BEFORE" : "AFTER"}</span><span>{String(i + 1).padStart(2, "0")}</span></div><span className="upload-icon">{input ? "▤" : "+"}</span><strong>{input?.name || `Choose ${side === "before" ? "original" : "revised"} subtitles`}</strong><span className="upload-help">{input ? `${(input.bytes.length / 1024).toFixed(1)} KiB · click to replace` : ".srt or .vtt · UTF-8 · up to 2 MiB"}</span><input type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" aria-label={`${side} subtitle file`} ref={el => { if (el) fileInputs.current[i] = el; }} onChange={e => void choose(e.target.files?.[0], side)} disabled={walletBusy || busy} /></label>; })}</div>
        <div className="compare-footer"><span>Text edits, timing shifts, additions and removals.</span><button className="primary-button" disabled={!before || !after || busy || walletBusy} onClick={() => void compare()}>{busy ? "Comparing locally…" : "Compare subtitles →"}</button></div>
      </section>{error && <div role="alert" className="error">{error}</div>}
      {report && <><section className="results" aria-label="Comparison results"><div className="section-top"><div><p className="eyebrow">02 / REVIEW THE CHANGES</p><h2>{total ? `${total} changes. One clear record.` : "No cue changes found."}</h2><p className="muted">{report.before.cues} → {report.after.cues} cues · {report.comparison.unchanged} unchanged · {report.before.format} → {report.after.format}</p></div><button className="secondary-button" onClick={() => download("cue-check-report.json", JSON.stringify(report, null, 2))}>Download report ↓</button></div>
        <div className="stats-grid">{Object.entries(report.comparison.counts).map(([kind, count]) => <button key={kind} className={`stat ${filter === kind ? "active" : ""}`} onClick={() => setFilter(filter === kind ? "all" : kind)}><strong>{count}</strong><span>{labels[kind as keyof typeof labels]}</span></button>)}</div>
        <div className="list-toolbar"><span>{filter === "all" ? "All changes" : labels[filter as keyof typeof labels]}</span>{filter !== "all" && <button className="text-button" onClick={() => setFilter("all")}>Show all</button>}<span className="muted">Aligned by content, not cue numbers</span></div>
        {report.comparison.warnings.map((warning, i) => <p className="notice" key={i}>{warning}</p>)}
        {!total && <p className="empty">{report.before.sha256 === report.after.sha256 ? "The input bytes are identical." : "Cue text, timing and settings are unchanged. File bytes differ, for example because of format, metadata or line endings."}</p>}
        {visible.slice(0, 200).map((change, i) => <article className="change-row" key={`${filter}-${i}`}><div className="change-kind"><span className={`change-tag ${change.kind}`}>{labels[change.kind]}</span>{change.textChanged && change.timeChanged && <small>also retimed</small>}{change.settingsChanged && change.kind !== "settings" && <small>also settings</small>}</div><div className="cue-pair"><CueView cue={change.before} missing="Not in the original" /><CueView cue={change.after} missing="Not in the revision" /></div></article>)}
        {visible.length > 200 && <p className="notice">Showing the first 200 changes. The downloaded report includes all {visible.length}.</p>}
      </section><section className="receipt-section" aria-label="Delivery receipt"><div className="receipt-copy"><p className="eyebrow">03 / VERIFY THE HANDOFF</p><h2>The right files.<br />A durable receipt.</h2><p>A fingerprint binds the exact original, revision and change summary. Anyone with the files can recompute it. Anchoring proves that fingerprint was recorded; it does not certify subtitle accuracy or approval.</p><dl className="file-hashes"><dt>Original SHA-256</dt><dd>{report.before.sha256}</dd><dt>Revision SHA-256</dt><dd>{report.after.sha256}</dd></dl></div><div className="receipt-panel"><div className="receipt-status"><span className={receipt?.confirmed ? "status-dot verified" : "status-dot"} />{receipt?.confirmed ? "Hybrid receipt confirmed on testnet" : receipt ? "Broadcast returned · verification pending" : "Local manifest ready"}</div><label className="hash-label">DELIVERY MANIFEST SHA-256</label><code className="manifest-hash" data-testid="manifest-hash">{report.manifestSha256}</code><div className="receipt-detail"><span>Network</span><code>{TESTNET_CHAIN}</code></div><div className="receipt-detail"><span>Signatures</span><strong>secp256k1 + ML-DSA-87</strong></div><div className="receipt-detail"><span>Recorded payload</span><strong>Manifest hash only</strong></div>
        {!receipt && <><label className="consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} disabled={walletBusy} /><span>I understand this sends 1 test uqor to my own address and pays a testnet fee. QoreX will show the memo and ask for approval.</span></label><details className="request-preview"><summary>Review the exact public payload</summary><code>{MEMO_PREFIX}{report.manifestSha256}</code><p>Recipient: {address || "your connected qor1… address"}<br />Amount: 0.000001 test QOR to yourself<br />Gas hint: 400,000 · wallet displays the fee</p></details><button className="primary-button full" disabled={!address || !consent || walletBusy} onClick={() => void anchor()}>{walletBusy ? "Waiting for QoreX…" : "Anchor hash with QoreX →"}</button>{!address && <p className="tiny">Connect QoreX on Testnet above to enable anchoring.</p>}</>}
        {receipt && <><div className="tx-line"><span>Transaction</span><a href={`${TESTNET_TX_LOOKUP}${receipt.wallet.txHash}`} target="_blank" rel="noreferrer">{shortHash(receipt.wallet.txHash)} ↗</a></div><p className="tiny">Wallet-reported shield: {receipt.wallet.shield}. {receipt.confirmed ? `Committed at block ${receipt.confirmed.height}; the exact memo, self-transfer and hybrid extension were re-read.` : "This is not yet a verified on-chain receipt."}</p><div className="receipt-actions"><button className="secondary-button" disabled={walletBusy} onClick={() => void checkReceipt()}>Check receipt</button><button className="secondary-button" onClick={() => download("cue-check-receipt.json", JSON.stringify({ schema: "cue-check/receipt-v1", manifest: report.manifest, manifestSha256: report.manifestSha256, walletReported: receipt.wallet, confirmed: receipt.confirmed || null, sender: receipt.sender }, null, 2))}>Export receipt ↓</button></div></>}
        {notice && <p role="status" className="notice">{notice}</p>}<button className="text-button export-manifest" onClick={() => download("cue-check-manifest.json", canonicalJson(report.manifest))}>Download canonical manifest ↓</button></div></section></>}
      {!report && <div className="workflow-note"><span>01 Compare locally</span><span>→</span><span>02 Review & export</span><span>→</span><span>03 Anchor a hash</span></div>}
      <footer><span>Cue Check · Original open-source work · MIT</span><span>Built with QoreChain SDK + QoreX · Testnet only</span></footer>
    </main></div>;
}
