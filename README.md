# Cue Check

Compare two subtitle revisions privately in a browser. Cue Check matches cues across SRT and WebVTT revisions and identifies text edits, retiming, additions and deletions. Both source files stay on the device. A small delivery manifest lets a reviewer verify which bytes were compared. The optional QoreX integration can record the manifest hash on QoreChain Testnet.

[Download the complete source](cue-check-source.zip) · [Watch the 33-second demo](cue-check-demo.webm) · [Test evidence](VALIDATION.md)

## Run locally

Use Node.js 22 or later. From the repository root, run the following commands.

```sh
unzip cue-check-source.zip -d cue-check
cd cue-check
npm ci
npm test
npm run build
npm start
```

The archive contains the TypeScript source, original examples, tests, lockfile, full project README and recording instructions. To inspect the subtitle matcher, open `src/subtitles.ts`. The manifest logic is in `src/report.ts` and the QoreX integration is in `src/qore.ts`. The demo covers the local comparison and manifest export. No on-chain receipt has been issued for the demonstration.

## Source integrity

The source archive contains 38 files. Its SHA-256 digest is `e3fb0b2f799f4252437f370807b53e9cfd7e69007f623976a67ff889890b36c3`.

MIT licensed. [License](LICENSE) · [Third-party notices](NOTICE) · [AI usage](AI_USAGE.md)
