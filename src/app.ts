import { applicationDefault, cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import type { FirebaseServices } from './services.js';

/** Where the Admin SDK gets its credentials. They stay on the agent host. */
export type FirebaseCredentials = 'application-default' | string | ServiceAccount;

export interface AppOptions {
	/** A service account key file path, a service account object, or `'application-default'` (the default). */
	credentials?: FirebaseCredentials;
	projectId?: string;
	databaseURL?: string;
	storageBucket?: string;
	/** An existing Admin SDK app to use instead of creating one. */
	app?: App;
	/** The name of the app created for the tools. Default `ai-firebase`, so it never clashes with the default app. */
	appName?: string;
}

/** Returns the app from the options, or finds or creates the named app. */
export function resolveApp(options: AppOptions): App {
	if (options.app) return options.app;
	const name = options.appName ?? 'ai-firebase';
	const existing = getApps().find((app) => app.name === name);
	if (existing) return existing;
	const credentials = options.credentials ?? 'application-default';
	return initializeApp(
		{
			credential: credentials === 'application-default' ? applicationDefault() : cert(credentials),
			projectId: options.projectId,
			databaseURL: options.databaseURL,
			storageBucket: options.storageBucket,
		},
		name,
	);
}

/**
 * Services from the Admin SDK, loaded on first use: no credentials are read and no SDK module is loaded
 * until a tool runs.
 */
export function lazyServices(options: AppOptions, injected: FirebaseServices = {}) {
	let app: App | undefined;
	const getApp = () => (app ??= resolveApp(options));
	const cache: FirebaseServices = { ...injected };
	return {
		async firestore() {
			if (!cache.firestore) {
				const { getFirestore } = await import('firebase-admin/firestore');
				cache.firestore = getFirestore(getApp()) as unknown as FirebaseServices['firestore'];
			}
			return cache.firestore!;
		},
		async auth() {
			if (!cache.auth) {
				const { getAuth } = await import('firebase-admin/auth');
				cache.auth = getAuth(getApp()) as unknown as FirebaseServices['auth'];
			}
			return cache.auth!;
		},
		async database() {
			if (!cache.database) {
				const { getDatabase } = await import('firebase-admin/database');
				cache.database = getDatabase(getApp()) as unknown as FirebaseServices['database'];
			}
			return cache.database!;
		},
		async storage() {
			if (!cache.storage) {
				const { getStorage } = await import('firebase-admin/storage');
				cache.storage = getStorage(getApp()).bucket(options.storageBucket) as unknown as FirebaseServices['storage'];
			}
			return cache.storage!;
		},
	};
}

export type LazyServices = ReturnType<typeof lazyServices>;
