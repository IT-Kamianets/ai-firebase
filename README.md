# ai-firebase

Firebase tools for the [IT Kamianets AI Framework](https://ai.itkamianets.com) (AI ITKP): Authentication,
Firestore, Realtime Database and Cloud Storage. Layer **Integrations**.
Package page: https://ai.itkamianets.com/packages/ai-firebase

> Status: **0.1.1**, on npm as `@wawjs/ai-firebase`. Firestore, Authentication, Realtime Database and Cloud Storage tools, read-only mode
> and allow lists work and are tested against in-memory fakes of the Admin SDK services. Not yet tried
> against a real Firebase project or the emulators.

Lets an agent work with a Firebase project: read and write data, manage users and files. It knows no
project: the agent passes the config, and the project's credentials stay on the agent host. The tools use
the official [`firebase-admin`](https://github.com/firebase/firebase-admin-node) SDK.

## Install


```bash
npm install @wawjs/ai-firebase
```

Requires Node.js 24 and [`@wawjs/ai-core`](https://github.com/IT-Kamianets/ai-core). Runtime dependencies:
`ai-core` and `firebase-admin`.

## Use it

```ts
import { createAgent } from '@wawjs/ai-core';
import { ollama } from '@wawjs/ai-ollama';
import { firebaseTools } from '@wawjs/ai-firebase';

const agent = createAgent({
	name: 'my-agent',
	provider: ollama({ model: 'auto' }),
	tools: firebaseTools({
		credentials: './service-account.json', // or a service account object, or 'application-default'
		projectId: 'my-project',
		databaseURL: 'https://my-project-default-rtdb.firebaseio.com',
		storageBucket: 'my-project.firebasestorage.app',
		services: ['firestore', 'storage'],
		collections: ['posts'],
		storagePrefixes: ['uploads/'],
		readOnly: false, // add write and delete tools; the user still approves each one
	}),
});
```

Nothing is read or connected until the first tool runs. Without `readOnly: false` the agent only gets
tools that change nothing in Firebase.

## API

| API | What it does |
|---|---|
| `firebaseTools(options)` | The Firebase tools for `createAgent`, for one project. Returns `Tool[]`. |
| `resolveApp(options)` | The Admin SDK app the tools use: `options.app`, or the named app (`ai-firebase` by default), created when missing. |

Options:

| Option | Default | What it does |
|---|---|---|
| `credentials` | `'application-default'` | A service account key file path, a service account object, or `'application-default'` (Google Application Default Credentials). |
| `projectId`, `databaseURL`, `storageBucket` | from the credentials | The project config passed to the Admin SDK. |
| `app` | none | An existing `firebase-admin` App to use instead of creating one. |
| `appName` | `'ai-firebase'` | The name of the app created for the tools, so it never clashes with the default app. |
| `services` | all four | Which of `'firestore'`, `'auth'`, `'database'`, `'storage'` get tools. |
| `readOnly` | `true` | Only tools that change nothing in Firebase. `false` adds the write and delete tools. |
| `collections` | all | Firestore collection paths the tools may touch (`['posts', 'users/7/notes']`); subcollections of an allowed path are allowed. |
| `databasePaths` | all | Realtime Database paths the tools may touch (`['/public']`). |
| `storagePrefixes` | all | Storage object prefixes the tools may touch (`['uploads/']`). |
| `maxResults` | `50` | The most documents, users or files one call returns (at most 1000). |
| `maxOutputChars` | `20000` | Longer outputs are cut with a note telling the model to narrow the request. |
| `instances` | none | Service objects to use instead of the Admin SDK ones (`{ firestore, auth, database, storage }`): tests, emulators, custom clients. The surface they need is in `src/services.ts`. |

Tools:

| Tool | Access | What it does |
|---|---|---|
| `firebase.firestore.get` | read | One document by path. |
| `firebase.firestore.query` | read | A collection with `where`, `orderBy` and `limit`, capped at `maxResults`. |
| `firebase.firestore.set` | write | Creates or replaces a document; `merge: true` changes only the given fields. |
| `firebase.firestore.delete` | delete | Deletes one document (not its subcollections). |
| `firebase.auth.users` | read | Lists users, a page at a time, without password hashes or salts. |
| `firebase.auth.create` | write | Creates a user by email, without a password: the user sets one through a reset or sign-in link. |
| `firebase.auth.disable` | write | Disables a user, or enables them again with `disabled: false`. |
| `firebase.database.get` | read | The value at a Realtime Database path. |
| `firebase.database.set` | write | Writes a value at a path (not the root, not `null`). |
| `firebase.database.delete` | delete | Removes a path and everything under it (not the root). |
| `firebase.storage.list` | read | Files under a prefix, with size, type and update time. |
| `firebase.storage.download` | read, write | Downloads a file to a path inside the agent's folder; never overwrites unless asked. |
| `firebase.storage.upload` | write | Uploads a file from the agent's folder. |

`firebase.storage.download` changes nothing in Firebase, so it stays in read-only mode, but it writes a
local file, so the agent asks the user first. Outputs are compact JSON; Firestore timestamps become ISO
dates and references become `{ "ref": "path" }`.

## Security

- Credentials stay on the agent host. Tools never return them, user password hashes or salts; errors are
  passed to the model with anything that looks like a private key removed.
- Narrowest access by default: read-only unless `readOnly: false`. Limit `services`, and use
  `collections`, `databasePaths` and `storagePrefixes` so the agent touches only the data it needs.
  Paths with `.` or `..` segments are refused.
- Write and delete tools declare `write` and `delete`, so `ai-core` asks the user before each one and
  shows a one-line summary.
- Local files: downloads and uploads resolve inside the agent's `cwd`, also through symlinks; anything
  outside is refused.
- The model never chooses a password: `firebase.auth.create` takes none.
- The Admin SDK bypasses Firebase Security Rules. Give the service account only the IAM roles the agent
  needs.

## Depends on / used by

- Depends on: `ai-core`, `firebase-admin`
- Used by: `ai-constructor-cli` (optional)

## Development

```bash
npm install
npm test   # builds and runs node --test against in-memory fakes (test/fakes.js); no network, no Firebase
```

To work on it next to an agent, clone it, `npm link` it and link it in the agent
(see [Build an agent](https://ai.itkamianets.com/docs/build-an-agent)).

## Contributing

Every change ships through a pull request with a changeset. Merging the "chore(release): publish" pull
request that Changesets opens publishes to npm with provenance. See [CONTRIBUTING.md](CONTRIBUTING.md). For
coding agents, see [AI.md](AI.md); breaking changes are in [BREAKING.md](BREAKING.md).

## License

MIT
