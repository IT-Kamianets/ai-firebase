# Agent Guide: ai-firebase

`ai-firebase` is the **Integrations** package of the IT Kamianets AI Framework (AI ITKP):
Firebase tools: Authentication, Firestore, Realtime Database and Cloud Storage.

The framework documentation is the source of truth for what this package does:

- Package page: https://ai.itkamianets.com/packages/ai-firebase
- All packages, as Markdown for agents: https://ai.itkamianets.com/packages.md
- Architecture: https://ai.itkamianets.com/docs/architecture
- Security: https://ai.itkamianets.com/docs/security

Status: 0.1.1 (on npm as `@wawjs/ai-firebase`). `firebaseTools()` with Firestore, Authentication, Realtime Database and Cloud Storage tools,
read-only mode and allow lists work, tested against in-memory fakes (`test/fakes.js`). Not yet tried against
a real Firebase project or the emulators.

## Source map

| File | What it holds |
|---|---|
| `src/tools.ts` | `firebaseTools()`: options, every tool, read-only filtering, allow list checks. |
| `src/app.ts` | `resolveApp()` (existing app or a named `ai-firebase` app) and the lazy Admin SDK services. |
| `src/services.ts` | The small Admin SDK surface the tools use; fakes and `options.instances` implement it. |
| `src/util.ts` | Path segments and allow lists, `insideCwd` (local paths, symlinks), compact JSON output with truncation, error redaction. |

## Stack and commands

- Node.js 24 LTS, TypeScript 7, ESM only, as few runtime dependencies as possible.
- `npm test` builds `src/` to `dist/` and runs `node --test` on `test/**/*.test.js`. Tests import from `dist/`.
- CI (`.github/workflows/ci.yml`) runs `npm test` on every push to `master` and on pull requests.
- Published to npm as `@wawjs/ai-firebase` when the owner asks for a release; no tags or GitHub releases. `ai-core` comes from npm (`^0.3.0 || ^0.4.0`).
- Check `firebase-admin` APIs in its current docs before changing calls to the SDK.

## Framework rules

- Layers, from generic to specific: schemas (`ai-*-schema`), core (`ai-core`), providers (`ai-<provider>`),
  integrations (`ai-<service>`), constructors (`ai-constructor-*`), agent packages (`<agent>-*`).
  Each layer uses only the layers above it.
- Depends on: `ai-core`. Add a framework dependency only when code first uses it.
- Every tool declares what it touches; the user approves privileged actions.
- Secrets stay on the agent host and never reach the model or apps.

## Rules for this package

- Credentials stay on the agent host, and tools never return secrets to the model or to apps.
- Grant the narrowest access: limit services and collections, and prefer read-only unless writing is needed.
- Writes and deletes are privileged actions that the user approves.
- Reads declare `['read']`, writes `['write']`, deletes `['delete']`; write and delete tools have a `summary`.
  A tool that changes Firebase is hidden when `readOnly` is on.
- Tests never touch the network or a real project: inject fakes through `options.instances`.
- Local files only inside the agent's `cwd` (`insideCwd`); never return user password hashes or credentials.

## Next steps

- Try the tools against the Firebase emulators and a real project.
- Firestore collection group queries and pagination with cursors.
- Per-collection access levels (read in one collection, write in another).
- A size limit for Storage downloads and Realtime Database reads (shallow reads through REST).

## Writing and commits

- Never use the em dash in any text: code, comments, docs or commit messages.
- Commit messages carry no Co-Authored-By or other AI attribution.
- When the API or status changes, update the catalog of the site repository
  (https://github.com/IT-Kamianets/ai.itkamianets.com, `src/data/catalog/packages.json` and `src/i18n/ua.json`) and the package docs
  in webart-work.
