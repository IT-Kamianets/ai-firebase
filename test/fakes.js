// In-memory fakes of the Firebase services surface that ai-firebase uses.
import { readFile, writeFile } from 'node:fs/promises';

const compare = {
	'<': (a, b) => a < b,
	'<=': (a, b) => a <= b,
	'==': (a, b) => a === b,
	'!=': (a, b) => a !== b,
	'>=': (a, b) => a >= b,
	'>': (a, b) => a > b,
	'array-contains': (a, b) => Array.isArray(a) && a.includes(b),
	in: (a, b) => b.includes(a),
};

export function fakeFirestore(initial = {}) {
	const docs = new Map(Object.entries(initial));
	const snapshot = (path) => ({
		id: path.split('/').at(-1),
		exists: docs.has(path),
		data: () => (docs.has(path) ? structuredClone(docs.get(path)) : undefined),
	});
	const query = (collection, filters = [], order = [], max = Infinity) => ({
		where: (field, op, value) => query(collection, [...filters, (d) => compare[op](d[field], value)], order, max),
		orderBy: (field, direction = 'asc') => query(collection, filters, [...order, [field, direction]], max),
		limit: (n) => query(collection, filters, order, n),
		async get() {
			let paths = [...docs.keys()].filter((p) => p.startsWith(`${collection}/`) && p.split('/').length === collection.split('/').length + 1);
			paths = paths.filter((p) => filters.every((f) => f(docs.get(p))));
			for (const [field, direction] of [...order].reverse()) {
				paths.sort((a, b) => {
					const x = docs.get(a)[field];
					const y = docs.get(b)[field];
					return (x < y ? -1 : x > y ? 1 : 0) * (direction === 'desc' ? -1 : 1);
				});
			}
			return { docs: paths.slice(0, max).map(snapshot) };
		},
	});
	return {
		docs,
		doc: (path) => ({
			get: async () => snapshot(path),
			set: async (data, options) => docs.set(path, options?.merge ? { ...docs.get(path), ...data } : structuredClone(data)),
			delete: async () => docs.delete(path),
		}),
		collection: (path) => query(path),
	};
}

export function fakeAuth(count = 3) {
	const users = Array.from({ length: count }, (_, i) => ({
		uid: `u${i + 1}`,
		email: `user${i + 1}@example.com`,
		disabled: false,
		emailVerified: true,
		passwordHash: 'SECRET_HASH',
		passwordSalt: 'SECRET_SALT',
		metadata: { creationTime: 'Mon, 01 Jun 2026 10:00:00 GMT' },
		providerData: [{ providerId: 'password' }],
	}));
	return {
		users,
		async listUsers(max = 1000, pageToken) {
			const start = pageToken ? Number(pageToken) : 0;
			const page = users.slice(start, start + max);
			return { users: page, pageToken: start + max < users.length ? String(start + max) : undefined };
		},
		async createUser(props) {
			const user = { uid: `u${users.length + 1}`, disabled: false, emailVerified: false, ...props };
			users.push(user);
			return user;
		},
		async updateUser(uid, props) {
			const user = users.find((u) => u.uid === uid);
			if (!user) throw new Error(`There is no user record corresponding to the provided identifier: ${uid}`);
			Object.assign(user, props);
			return user;
		},
	};
}

export function fakeDatabase(initial = {}) {
	let root = structuredClone(initial);
	const parts = (path) => path.split('/').filter(Boolean);
	const read = (path) => parts(path).reduce((node, key) => (node && typeof node === 'object' ? node[key] : undefined), root);
	return {
		get root() {
			return root;
		},
		ref: (path) => ({
			get: async () => {
				const value = read(path);
				return { exists: () => value !== undefined && value !== null, val: () => structuredClone(value ?? null) };
			},
			set: async (value) => {
				const keys = parts(path);
				if (keys.length === 0) return void (root = value);
				let node = root;
				for (const key of keys.slice(0, -1)) node = node[key] ??= {};
				node[keys.at(-1)] = structuredClone(value);
			},
			remove: async () => {
				const keys = parts(path);
				let node = root;
				for (const key of keys.slice(0, -1)) node = node?.[key];
				if (node) delete node[keys.at(-1)];
			},
		}),
	};
}

export function fakeBucket(files = {}) {
	const objects = new Map(Object.entries(files));
	const file = (name) => ({
		name,
		metadata: { size: String(objects.get(name)?.length ?? 0), contentType: 'text/plain', updated: '2026-11-01T00:00:00Z' },
		async download({ destination }) {
			if (!objects.has(name)) throw new Error(`No such object: ${name}`);
			await writeFile(destination, objects.get(name));
		},
	});
	return {
		name: 'test-bucket',
		objects,
		file,
		async getFiles({ prefix = '', maxResults = 1000 }) {
			return [[...objects.keys()].filter((n) => n.startsWith(prefix)).slice(0, maxResults).map(file)];
		},
		async upload(localPath, { destination }) {
			objects.set(destination, await readFile(localPath, 'utf8'));
		},
	};
}

