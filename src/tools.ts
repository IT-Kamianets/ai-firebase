import { mkdir, stat } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { defineTool, type Tool, type ToolDefinition } from '@wawjs/ai-core';
import { lazyServices, type AppOptions } from './app.js';
import type { FirebaseServices, UserLike } from './services.js';
import { allowedPath, allowedPrefix, failure, insideCwd, output, refused, segments } from './util.js';

export type FirebaseService = 'firestore' | 'auth' | 'database' | 'storage';

export interface FirebaseToolsOptions extends AppOptions {
	/** Which services get tools. Default: all four. */
	services?: FirebaseService[];
	/** Only tools that change nothing in Firebase. Default `true`; set `false` to add write and delete tools. */
	readOnly?: boolean;
	/** Firestore collection paths the tools may touch, such as `['posts', 'users/7/notes']`. Default: all. */
	collections?: string[];
	/** Realtime Database paths the tools may touch, such as `['/public']`. Default: all. */
	databasePaths?: string[];
	/** Storage object prefixes the tools may touch, such as `['uploads/']`. Default: all. */
	storagePrefixes?: string[];
	/** The most documents, users or files one call returns. Default 50, at most 1000. */
	maxResults?: number;
	/** Longer outputs are cut with a note. Default 20000 characters. */
	maxOutputChars?: number;
	/** Service objects to use instead of the Admin SDK ones (tests, emulators, custom clients). */
	instances?: FirebaseServices;
}

const WHERE_OPS = ['<', '<=', '==', '!=', '>=', '>', 'array-contains', 'in', 'not-in', 'array-contains-any'];

/** A user record without hashes, salts or tokens. */
const safeUser = (user: UserLike) => ({
	uid: user.uid,
	email: user.email,
	displayName: user.displayName,
	phoneNumber: user.phoneNumber,
	disabled: user.disabled,
	emailVerified: user.emailVerified,
	created: user.metadata?.creationTime,
	lastSignIn: user.metadata?.lastSignInTime,
	providers: user.providerData?.map((p) => p.providerId),
	customClaims: user.customClaims,
});

/**
 * Firebase tools for an `ai-core` agent: Firestore, Authentication, Realtime Database and Cloud Storage.
 * Read-only unless `readOnly: false`; write and delete tools declare it, so the agent asks the user.
 */
export function firebaseTools(options: FirebaseToolsOptions = {}): Tool[] {
	const enabled = new Set<FirebaseService>(options.services ?? ['firestore', 'auth', 'database', 'storage']);
	const readOnly = options.readOnly ?? true;
	const maxResults = Math.min(Math.max(1, options.maxResults ?? 50), 1000);
	const maxChars = options.maxOutputChars ?? 20000;
	const services = lazyServices(options, options.instances);
	const out = (value: unknown) => output(value, maxChars);
	const limitOf = (limit: number | undefined) => Math.min(Math.max(1, limit ?? maxResults), maxResults);
	const limitSchema = { type: 'integer', minimum: 1, description: `At most ${maxResults}.` } as const;

	/** Tools and whether they change Firebase. */
	const tools: { changes: boolean; service: FirebaseService; definition: ToolDefinition }[] = [];
	const add = (service: FirebaseService, changes: boolean, definition: ToolDefinition) => tools.push({ service, changes, definition });

	// Firestore

	const collectionOf = (path: string) => {
		const parts = segments(path);
		return parts.length % 2 === 0 ? parts.slice(0, -1).join('/') : parts.join('/');
	};
	const checkFirestore = (path: string) =>
		allowedPath(path, options.collections) ? undefined : refused(`collection "${collectionOf(path)}" is not in the allowed collections`);
	const documentPath = (path: string) => {
		const parts = segments(path);
		if (parts.length === 0 || parts.length % 2 !== 0) {
			throw new Error(`"${path}" is not a document path (collection/id, with an even number of segments)`);
		}
		return parts.join('/');
	};

	add('firestore', false, {
		name: 'firebase.firestore.get',
		description: 'Reads one Firestore document by path (collection/id, or deeper like users/7/orders/1).',
		input: { type: 'object', properties: { path: { type: 'string', description: 'Document path.' } }, required: ['path'], additionalProperties: false },
		access: ['read'],
		run: async ({ path }: { path: string }) => {
			try {
				const denied = checkFirestore(path);
				if (denied) return denied;
				const doc = await (await services.firestore()).doc(documentPath(path)).get();
				return doc.exists ? out({ id: doc.id, data: doc.data() }) : `No document at ${path}.`;
			} catch (error) {
				return failure(error);
			}
		},
	});

	add('firestore', false, {
		name: 'firebase.firestore.query',
		description: `Queries a Firestore collection with optional where filters, ordering and a limit (at most ${maxResults} documents).`,
		input: {
			type: 'object',
			properties: {
				collection: { type: 'string', description: 'Collection path, such as posts or users/7/orders.' },
				where: {
					type: 'array',
					items: {
						type: 'object',
						properties: { field: { type: 'string' }, op: { type: 'string', enum: WHERE_OPS }, value: {} },
						required: ['field', 'op', 'value'],
					},
				},
				orderBy: {
					type: 'array',
					items: { type: 'object', properties: { field: { type: 'string' }, direction: { type: 'string', enum: ['asc', 'desc'] } }, required: ['field'] },
				},
				limit: limitSchema,
			},
			required: ['collection'],
			additionalProperties: false,
		},
		access: ['read'],
		run: async (input: { collection: string; where?: { field: string; op: string; value: unknown }[]; orderBy?: { field: string; direction?: 'asc' | 'desc' }[]; limit?: number }) => {
			try {
				const parts = segments(input.collection);
				if (parts.length % 2 !== 1) return refused(`"${input.collection}" is not a collection path (an odd number of segments)`);
				const denied = checkFirestore(input.collection);
				if (denied) return denied;
				let query = (await services.firestore()).collection(parts.join('/'));
				for (const w of input.where ?? []) query = query.where(w.field, w.op, w.value);
				for (const o of input.orderBy ?? []) query = query.orderBy(o.field, o.direction ?? 'asc');
				const limit = limitOf(input.limit);
				const snapshot = await query.limit(limit).get();
				const docs = snapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() }));
				return out({ count: docs.length, limit, docs });
			} catch (error) {
				return failure(error);
			}
		},
	});

	add('firestore', true, {
		name: 'firebase.firestore.set',
		description: 'Creates or replaces a Firestore document. With merge: true, only the given fields change.',
		input: {
			type: 'object',
			properties: { path: { type: 'string', description: 'Document path.' }, data: { type: 'object' }, merge: { type: 'boolean' } },
			required: ['path', 'data'],
			additionalProperties: false,
		},
		access: ['write'],
		summary: ({ path, merge }: { path: string; merge?: boolean }) => `${merge ? 'Update' : 'Write'} Firestore document ${path}`,
		run: async ({ path, data, merge }: { path: string; data: Record<string, unknown>; merge?: boolean }) => {
			try {
				const denied = checkFirestore(path);
				if (denied) return denied;
				await (await services.firestore()).doc(documentPath(path)).set(data, { merge: merge ?? false });
				return `${merge ? 'Updated' : 'Wrote'} ${path}.`;
			} catch (error) {
				return failure(error);
			}
		},
	});

	add('firestore', true, {
		name: 'firebase.firestore.delete',
		description: 'Deletes one Firestore document. Its subcollections are not deleted.',
		input: { type: 'object', properties: { path: { type: 'string', description: 'Document path.' } }, required: ['path'], additionalProperties: false },
		access: ['delete'],
		summary: ({ path }: { path: string }) => `Delete Firestore document ${path}`,
		run: async ({ path }: { path: string }) => {
			try {
				const denied = checkFirestore(path);
				if (denied) return denied;
				await (await services.firestore()).doc(documentPath(path)).delete();
				return `Deleted ${path}.`;
			} catch (error) {
				return failure(error);
			}
		},
	});

	// Authentication

	add('auth', false, {
		name: 'firebase.auth.users',
		description: `Lists Authentication users (at most ${maxResults} per call). Pass pageToken from the last answer for the next page.`,
		input: { type: 'object', properties: { limit: limitSchema, pageToken: { type: 'string' } }, additionalProperties: false },
		access: ['read'],
		run: async ({ limit, pageToken }: { limit?: number; pageToken?: string }) => {
			try {
				const result = await (await services.auth()).listUsers(limitOf(limit), pageToken);
				return out({ count: result.users.length, users: result.users.map(safeUser), pageToken: result.pageToken });
			} catch (error) {
				return failure(error);
			}
		},
	});

	add('auth', true, {
		name: 'firebase.auth.create',
		description: 'Creates an Authentication user without a password; the user sets one through a reset or sign-in link.',
		input: {
			type: 'object',
			properties: { email: { type: 'string' }, displayName: { type: 'string' }, emailVerified: { type: 'boolean' }, disabled: { type: 'boolean' } },
			required: ['email'],
			additionalProperties: false,
		},
		access: ['write'],
		summary: ({ email }: { email: string }) => `Create Firebase user ${email}`,
		run: async (input: { email: string; displayName?: string; emailVerified?: boolean; disabled?: boolean }) => {
			try {
				const user = await (await services.auth()).createUser(input);
				return out({ created: safeUser(user) });
			} catch (error) {
				return failure(error);
			}
		},
	});

	add('auth', true, {
		name: 'firebase.auth.disable',
		description: 'Disables an Authentication user so they cannot sign in, or enables them again with disabled: false.',
		input: { type: 'object', properties: { uid: { type: 'string' }, disabled: { type: 'boolean', default: true } }, required: ['uid'], additionalProperties: false },
		access: ['write'],
		summary: ({ uid, disabled }: { uid: string; disabled?: boolean }) => `${disabled === false ? 'Enable' : 'Disable'} Firebase user ${uid}`,
		run: async ({ uid, disabled }: { uid: string; disabled?: boolean }) => {
			try {
				const user = await (await services.auth()).updateUser(uid, { disabled: disabled ?? true });
				return `${user.disabled ? 'Disabled' : 'Enabled'} user ${user.uid}.`;
			} catch (error) {
				return failure(error);
			}
		},
	});

	// Realtime Database

	const databasePath = (path: string) => `/${segments(path).join('/')}`;
	const checkDatabase = (path: string) => (allowedPath(path, options.databasePaths) ? undefined : refused(`database path "${path}" is not in the allowed paths`));

	add('database', false, {
		name: 'firebase.database.get',
		description: 'Reads the value at a Realtime Database path, with everything under it.',
		input: { type: 'object', properties: { path: { type: 'string', description: 'Path such as /posts/7.' } }, required: ['path'], additionalProperties: false },
		access: ['read'],
		run: async ({ path }: { path: string }) => {
			try {
				const denied = checkDatabase(path);
				if (denied) return denied;
				const snapshot = await (await services.database()).ref(databasePath(path)).get();
				return snapshot.exists() ? out(snapshot.val()) : `No value at ${databasePath(path)}.`;
			} catch (error) {
				return failure(error);
			}
		},
	});

	add('database', true, {
		name: 'firebase.database.set',
		description: 'Writes a value at a Realtime Database path, replacing what is there. Use firebase.database.delete to remove.',
		input: { type: 'object', properties: { path: { type: 'string' }, value: {} }, required: ['path', 'value'], additionalProperties: false },
		access: ['write'],
		summary: ({ path }: { path: string }) => `Write Realtime Database ${path}`,
		run: async ({ path, value }: { path: string; value: unknown }) => {
			try {
				if (value === null) return refused('value is null; use firebase.database.delete to remove data');
				if (segments(path).length === 0) return refused('writing the database root is not allowed');
				const denied = checkDatabase(path);
				if (denied) return denied;
				await (await services.database()).ref(databasePath(path)).set(value);
				return `Wrote ${databasePath(path)}.`;
			} catch (error) {
				return failure(error);
			}
		},
	});

	add('database', true, {
		name: 'firebase.database.delete',
		description: 'Removes the value at a Realtime Database path and everything under it.',
		input: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false },
		access: ['delete'],
		summary: ({ path }: { path: string }) => `Delete Realtime Database ${path} and everything under it`,
		run: async ({ path }: { path: string }) => {
			try {
				if (segments(path).length === 0) return refused('deleting the database root is not allowed');
				const denied = checkDatabase(path);
				if (denied) return denied;
				await (await services.database()).ref(databasePath(path)).remove();
				return `Deleted ${databasePath(path)}.`;
			} catch (error) {
				return failure(error);
			}
		},
	});

	// Cloud Storage

	const checkStorage = (name: string) => (allowedPrefix(name, options.storagePrefixes) ? undefined : refused(`storage path "${name}" is not under the allowed prefixes`));

	add('storage', false, {
		name: 'firebase.storage.list',
		description: `Lists files in the Storage bucket under a prefix (at most ${maxResults}).`,
		input: { type: 'object', properties: { prefix: { type: 'string', description: 'Such as uploads/2026/.' }, limit: limitSchema }, additionalProperties: false },
		access: ['read'],
		run: async ({ prefix, limit }: { prefix?: string; limit?: number }) => {
			try {
				const denied = checkStorage(prefix ?? '');
				if (denied) return denied;
				const max = limitOf(limit);
				const [files] = await (await services.storage()).getFiles({ prefix: prefix || undefined, maxResults: max, autoPaginate: false });
				const list = files.slice(0, max).map((f) => ({
					name: f.name,
					size: f.metadata?.size === undefined ? undefined : Number(f.metadata.size),
					contentType: f.metadata?.contentType,
					updated: f.metadata?.updated,
				}));
				return out({ count: list.length, limit: max, files: list });
			} catch (error) {
				return failure(error);
			}
		},
	});

	add('storage', false, {
		name: 'firebase.storage.download',
		description: "Downloads a Storage file to a path inside the agent's folder. Refuses to overwrite unless overwrite: true.",
		input: {
			type: 'object',
			properties: {
				path: { type: 'string', description: 'Object name in the bucket.' },
				to: { type: 'string', description: "Local path relative to the agent's folder. Default: the file name." },
				overwrite: { type: 'boolean' },
			},
			required: ['path'],
			additionalProperties: false,
		},
		access: ['read', 'write'],
		summary: ({ path, to }: { path: string; to?: string }) => `Download Storage ${path} to ${to ?? basename(path)}`,
		run: async ({ path, to, overwrite }: { path: string; to?: string; overwrite?: boolean }, context) => {
			try {
				const denied = checkStorage(path);
				if (denied) return denied;
				const target = await insideCwd(context.cwd, to ?? basename(path));
				const exists = await stat(target).then(() => true, () => false);
				if (exists && !overwrite) return refused(`${to ?? basename(path)} already exists; pass overwrite: true to replace it`);
				await mkdir(dirname(target), { recursive: true });
				await (await services.storage()).file(path).download({ destination: target });
				return `Downloaded ${path} to ${to ?? basename(path)}.`;
			} catch (error) {
				return failure(error);
			}
		},
	});

	add('storage', true, {
		name: 'firebase.storage.upload',
		description: "Uploads a local file from the agent's folder to the Storage bucket, replacing a file with the same name.",
		input: {
			type: 'object',
			properties: {
				from: { type: 'string', description: "Local path relative to the agent's folder." },
				path: { type: 'string', description: 'Object name in the bucket.' },
			},
			required: ['from', 'path'],
			additionalProperties: false,
		},
		access: ['write'],
		summary: ({ from, path }: { from: string; path: string }) => `Upload ${from} to Storage ${path}`,
		run: async ({ from, path }: { from: string; path: string }, context) => {
			try {
				const denied = checkStorage(path);
				if (denied) return denied;
				const source = await insideCwd(context.cwd, from);
				const info = await stat(source).catch(() => undefined);
				if (!info?.isFile()) return refused(`${from} is not a file`);
				await (await services.storage()).upload(source, { destination: path });
				return `Uploaded ${from} to ${path}.`;
			} catch (error) {
				return failure(error);
			}
		},
	});

	return tools.filter((t) => enabled.has(t.service) && (!readOnly || !t.changes)).map((t) => defineTool(t.definition));
}
