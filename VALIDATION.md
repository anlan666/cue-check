# Validation record — 2026-12-02

Completed with Node.js 22 and a separate headless Google Chrome profile:

- `npm test`: 30 tests passed (20 subtitle/report, 10 QoreX request/committed-transaction inspection).
- `npm run build`: TypeScript checking and production Vite build passed. An upstream annotation warning and a large lazily loaded SDK-chunk warning are non-fatal. The local comparison entry is approximately 199 kB uncompressed; the SDK is loaded on receipt verification.
- `npm run test:e2e`: 6 production-browser tests passed. Local file comparison and report export made zero POST requests, zero external requests and produced no browser errors. Desktop and 390 px mobile layouts were inspected. Two wallet scenarios use explicitly synthetic responses, not real signatures.
- The independent offline CLI reproduced the original sample manifest SHA-256 `42f88df4ac6593b9845f64782a49339258ea1f36f3b4dcc3c39ab07b4cac3b3e`. A changed input byte and an incorrect expected receipt hash were each rejected.
- Six manual assertions against the Vercel adapter covered disallowed POST, disallowed path, allowed latest-block GET, allowed transaction GET, HEAD and upstream failure. Upstream reads were mocked for these adapter assertions.
- The real public REST latest-block endpoint was read successfully through the local production `/lcd` proxy and reported `qorechain-diana`. A separate public transaction lookup confirmed that the documented `PQCHybridSignature` extension uses the `pqc_signature` field. This is an API integration check, **not this project's on-chain receipt**.
- `demo/cue-check-local-demo.webm`: real browser recording, 32.48 seconds, 1600×900, VP9 WebM, no audio. Its request log confirmed zero upload or external requests, with no wallet connection or transaction. Review frames and the cover were visually inspected.

No wallet seed/private key was read, generated or placed in the project. No wallet was connected, no transaction was signed/broadcast and no competition entry was submitted by this development run. Real QoreX approval, public deployment and submission remain separate operations.
