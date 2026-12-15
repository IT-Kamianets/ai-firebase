# AI.md: @wawjs/ai-firebase

For coding agents that use or change this package. People read `README.md`.

## What it is

Tools for agents built on `@wawjs/ai-core` (AI ITKP, layer Integrations) that work with Firebase through the
Admin SDK: Firestore, Authentication, Realtime Database and Cloud Storage. ESM only, Node.js 24. Dependencies:
`@wawjs/ai-core` and `firebase-admin`. Nothing connects until the first tool runs.

## Public API

- `firebaseTools(options?)` returns `Tool[]` for `createAgent({ tools })`. Only the tools of `options.services`
  (all four by default) are included, and only read tools unless `readOnly: false`.
- `resolveApp(options)`: the Admin SDK app the tools use (`options.app`, or the app named `appName`, default
  `ai-firebase`, created when missing).
- Types: `FirebaseToolsOptions`, `FirebaseService`, `AppOptions`, `FirebaseCredentials`, and the service
  surfaces in `src/services.ts`.
- `packageName`: `'@wawjs/ai-firebase'`.

Tools (name: access): `firebase.firestore.get` read, `.query` read, `.set` write, `.delete` delete;
`firebase.auth.users` read, `.create` write, `.disable` write; `firebase.database.get` read, `.set` write,
`.delete` delete; `firebase.storage.list` read, `.download` read and write (writes a local file),
`.upload` write.

Options: `credentials` (key file path, service account object or `'application-default'`), `projectId`,
`databaseURL`, `storageBucket`, `app`, `appName`, `services`, `readOnly` (default `true`), `collections`,
`databasePaths`, `storagePrefixes` (allow lists), `maxResults` (50, at most 1000), `maxOutputChars` (20000),
`instances` (fakes or emulator clients).

```ts
import { firebaseTools } from '@wawjs/ai-firebase';

const tools = firebaseTools({
	credentials: './service-account.json',
	services: ['firestore', 'storage'],
	collections: ['posts'],
	storagePrefixes: ['uploads/'],
});
```

## Rules for using it

- Grant the narrowest access: keep `readOnly` on unless writing is needed, limit `services`, and set
  `collections`, `databasePaths` and `storagePrefixes`. Paths with `.` or `..` segments are refused.
- Write and delete tools declare `write` and `delete` with a `summary`, so `ai-core` asks the user before each.
  Do not mark them trusted for the agent.
- Credentials stay on the agent host. Tools never return secrets, password hashes or salts; errors have private
  keys stripped. `firebase.auth.create` takes no password on purpose: the user sets one by a reset link.
- Local files for storage tools resolve inside the agent's `cwd` (links included).
- The Admin SDK bypasses Security Rules: give the service account only the IAM roles the agent needs.

## Traps

- Tests never touch the network or a real project: inject fakes through `options.instances` (`test/fakes.js`).
- Tests import from `dist/`: run `npm test` (it builds first).
- `firebase.storage.download` stays in read-only mode but writes a local file; the agent asks the user.
- Outputs are compact JSON and cut at `maxOutputChars` with a note; Firestore timestamps become ISO dates and
  references become `{ "ref": "path" }`.
