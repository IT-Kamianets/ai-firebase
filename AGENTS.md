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
- CI (`.github/workflows/ci.yml`) runs `npm test` on every push to `master` and on pull requests, plus the changeset check, a release dry run and the pkg.pr.new preview.
- Published to npm as `@wawjs/ai-firebase` only from pull requests (Changesets, trusted publishing); see "Pull requests and releases". `ai-core` comes from npm at an exact version (`"@wawjs/ai-core": "0.4.2"`): exact versions only, never `^`, `~` or `||`, and `.npmrc` has `save-exact=true` (owner decision 2026-12-20).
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

## Pull requests and releases (agents open them)

Follow `CONTRIBUTING.md`. The owner reviews and merges; agents never merge a pull request, never merge the release
pull request and never tag, publish or create a GitHub release by hand.

1. `git switch master && git pull`, then `git switch -c <type>/<topic>` (`fix/`, `feat/`, `docs/`, `chore/`).
2. Make the change with its tests and docs; run `npm test`.
3. Write the changeset by hand as `.changeset/<topic>.md` (`'@wawjs/ai-firebase': patch|minor` and one or two sentences
   for app developers). `src/`, `package.json`, `README.md`, `AI.md`, `BREAKING.md` and `LICENSE` ship; a change to
   them needs a changeset, or an empty one (`npx changeset --empty`) when it ships nothing. CI, tests and
   repository docs need none. Keep `README.md`, `AI.md` and `BREAKING.md` in step with the code.
4. Commit in conventional style with a plain message, push the branch, and open the pull request with
   `gh pr create --base master` and a body that follows `.github/PULL_REQUEST_TEMPLATE.md`; request a Copilot review.
5. Watch CI and fix failures on the branch. The Changeset job fails when shipped files changed without a
   changeset; the Preview job publishes a pkg.pr.new build (never commit its URL).
6. After the owner merges, the Release workflow opens or updates "chore(release): publish". Check its version bump
   and `CHANGELOG.md` entry and tell the owner; merging it releases.

How a release works: `.github/workflows/release.yml` runs `changesets/action` with `scripts/release.mjs` as the
publish script. It builds, publishes `./` when the version is not on npm yet with `npm publish --provenance`
(trusted publishing over OIDC, no npm token in the repository), creates the tag `@wawjs/ai-firebase@<version>` and
writes it to `CHANGESETS_OUTPUT`; the action pushes the tag and creates the GitHub release from `CHANGELOG.md`.
`npm run release:dry-run` shows what would be published. The package's trusted publisher on npmjs.com is
`IT-Kamianets/ai-firebase` with `release.yml`.

## Writing and commits

- Never use the em dash in any text: code, comments, docs or commit messages.
- Commit messages carry no Co-Authored-By or other AI attribution.
- When the API or status changes, update the catalog of the site repository
  (https://github.com/IT-Kamianets/ai.itkamianets.com, `src/data/catalog/packages.json` and `src/i18n/ua.json`) and the package docs
  in webart-work.
