# ai-firebase

Firebase tools: Authentication, Firestore, Realtime Database and Cloud Storage.

Part of the [IT Kamianets AI Framework](https://ai.itkamianets.com) (AI ITKP), layer **Integrations**.
Package page: https://ai.itkamianets.com/packages/ai-firebase

> Status: **initialized**. The repository, build, tests and CI are set up; the API below is planned
> and not written yet. Names and APIs may still change. Not published to npm yet.

Lets an agent work with a Firebase project: read and write data, manage users and files. It knows no project: the agent passes the config, and the project's credentials stay on the agent host.

## Planned API

| API | What it does |
|---|---|
| `firebaseTools(options)` | The Firebase tools for `createAgent`, for one project. |
| `firebase.firestore.get / set / query / delete` | Reads and writes Firestore documents. |
| `firebase.auth.users` | Lists, creates and disables users. |
| `firebase.storage.upload / download` | Moves files to and from Cloud Storage. |

## Depends on / used by

- Depends on: `ai-core`
- Used by: `ai-constructor-cli` (optional)

## Development

Node.js 24 LTS, TypeScript, ESM only.

```bash
npm install
npm test      # builds to dist/ and runs node --test
```

To work on it next to an agent, clone it, `npm link` it and link it in the agent
(see [Build an agent](https://ai.itkamianets.com/docs/build-an-agent)).

## License

MIT
