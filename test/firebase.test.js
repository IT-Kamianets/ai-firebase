import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgent } from '@wawjs/ai-core';
import { scriptedProvider, textStep, toolStep } from '@wawjs/ai-core/testing';
import { firebaseTools } from '../dist/index.js';
import { fakeAuth, fakeBucket, fakeDatabase, fakeFirestore } from './fakes.js';

const fakes = () => ({
	firestore: fakeFirestore({
		'posts/1': { title: 'Hello', votes: 3, tags: ['news'] },
		'posts/2': { title: 'World', votes: 10, tags: [] },
		'posts/3': { title: 'Again', votes: 7, tags: ['news'] },
		'users/7': { name: 'Ann' },
		'users/7/notes/a': { text: 'note' },
		'secrets/k': { key: 'x' },
	}),
	auth: fakeAuth(3),
	database: fakeDatabase({ public: { motd: 'hi', count: 2 }, private: { token: 't' } }),
	storage: fakeBucket({ 'uploads/a.txt': 'alpha', 'uploads/sub/b.txt': 'beta', 'private/c.txt': 'gamma' }),
});

const context = (cwd = process.cwd()) => ({ sessionId: 's', callId: 'c', signal: new AbortController().signal, cwd });

function setup(options = {}) {
	const instances = fakes();
	const tools = firebaseTools({ instances, ...options });
	const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
	const call = (name, input, cwd) => {
		const tool = byName[name];
		assert.ok(tool, `tool ${name} exists`);
		return tool.run(input, context(cwd));
	};
	return { instances, tools, byName, call };
}

const text = (result) => (typeof result === 'string' ? result : result.output);
const isError = (result) => typeof result === 'object' && result.isError === true;

test('read-only by default: only read tools, all declared read', () => {
	const { tools } = setup();
	assert.deepEqual(tools.map((t) => t.name).sort(), [
		'firebase.auth.users',
		'firebase.database.get',
		'firebase.firestore.get',
		'firebase.firestore.query',
		'firebase.storage.download',
		'firebase.storage.list',
	]);
	for (const t of tools) assert.ok(t.access.includes('read'), t.name);
	// Download writes a local file, so it still asks the user.
	assert.deepEqual(tools.find((t) => t.name === 'firebase.storage.download').access, ['read', 'write']);
});

test('readOnly: false adds write and delete tools with approval summaries', () => {
	const { tools } = setup({ readOnly: false });
	assert.equal(tools.length, 13);
	for (const t of tools.filter((t) => !t.access.includes('read'))) {
		assert.ok(t.access.every((a) => a === 'write' || a === 'delete'), t.name);
		assert.equal(typeof t.summary, 'function', t.name);
	}
	assert.deepEqual(tools.find((t) => t.name === 'firebase.firestore.delete').access, ['delete']);
	assert.deepEqual(tools.find((t) => t.name === 'firebase.firestore.set').access, ['write']);
	assert.equal(tools.find((t) => t.name === 'firebase.firestore.set').summary({ path: 'posts/1' }), 'Write Firestore document posts/1');
});

test('services limits which tools exist', () => {
	const { tools } = setup({ services: ['firestore'], readOnly: false });
	assert.ok(tools.every((t) => t.name.startsWith('firebase.firestore.')));
	assert.equal(tools.length, 4);
});

test('firestore get and query', async () => {
	const { call } = setup();
	assert.deepEqual(JSON.parse(await call('firebase.firestore.get', { path: 'posts/1' })), { id: '1', data: { title: 'Hello', votes: 3, tags: ['news'] } });
	assert.match(await call('firebase.firestore.get', { path: 'posts/9' }), /No document/);
	assert.ok(isError(await call('firebase.firestore.get', { path: 'posts' })));

	const result = JSON.parse(
		await call('firebase.firestore.query', {
			collection: 'posts',
			where: [{ field: 'tags', op: 'array-contains', value: 'news' }],
			orderBy: [{ field: 'votes', direction: 'desc' }],
		}),
	);
	assert.deepEqual(result.docs.map((d) => d.id), ['3', '1']);
	const sub = JSON.parse(await call('firebase.firestore.query', { collection: 'users/7/notes' }));
	assert.deepEqual(sub.docs.map((d) => d.id), ['a']);
});

test('firestore query results are capped by maxResults', async () => {
	const { call } = setup({ maxResults: 2 });
	const result = JSON.parse(await call('firebase.firestore.query', { collection: 'posts', limit: 100 }));
	assert.equal(result.count, 2);
	assert.equal(result.limit, 2);
});

test('firestore timestamps and references become plain JSON', async () => {
	const instances = fakes();
	const raw = {
		at: { toDate: () => new Date('2026-01-02T03:04:05Z') },
		author: { id: '7', path: 'users/7', parent: {}, firestore: {} },
	};
	instances.firestore.doc = () => ({ get: async () => ({ id: 't', exists: true, data: () => raw }) });
	const tool = firebaseTools({ instances }).find((t) => t.name === 'firebase.firestore.get');
	const { data } = JSON.parse(await tool.run({ path: 'posts/t' }, context()));
	assert.deepEqual(data, { at: '2026-01-02T03:04:05.000Z', author: { ref: 'users/7' } });
});

test('firestore set and delete', async () => {
	const { call, instances } = setup({ readOnly: false });
	await call('firebase.firestore.set', { path: 'posts/4', data: { title: 'New' } });
	assert.deepEqual(instances.firestore.docs.get('posts/4'), { title: 'New' });
	await call('firebase.firestore.set', { path: 'posts/4', data: { votes: 1 }, merge: true });
	assert.deepEqual(instances.firestore.docs.get('posts/4'), { title: 'New', votes: 1 });
	await call('firebase.firestore.delete', { path: 'posts/4' });
	assert.equal(instances.firestore.docs.has('posts/4'), false);
});

test('the collection allow list refuses other collections', async () => {
	const { call, instances } = setup({ readOnly: false, collections: ['posts', 'users/7/notes'] });
	assert.ok(!isError(await call('firebase.firestore.get', { path: 'posts/1' })));
	assert.ok(!isError(await call('firebase.firestore.query', { collection: 'users/7/notes' })));
	for (const [name, input] of [
		['firebase.firestore.get', { path: 'secrets/k' }],
		['firebase.firestore.get', { path: 'users/7' }],
		['firebase.firestore.query', { collection: 'secrets' }],
		['firebase.firestore.query', { collection: 'posts-old' }],
		['firebase.firestore.set', { path: 'secrets/k', data: { key: 'y' } }],
		['firebase.firestore.delete', { path: 'secrets/k' }],
		['firebase.firestore.get', { path: 'posts/../secrets/k' }],
	]) {
		const result = await call(name, input);
		assert.ok(isError(result), `${name} ${JSON.stringify(input)}`);
	}
	assert.deepEqual(instances.firestore.docs.get('secrets/k'), { key: 'x' });
});

test('auth users never include password hashes; create and disable', async () => {
	const { call, instances } = setup({ readOnly: false });
	const raw = await call('firebase.auth.users', { limit: 2 });
	assert.doesNotMatch(raw, /SECRET/);
	const page = JSON.parse(raw);
	assert.deepEqual(page.users.map((u) => u.uid), ['u1', 'u2']);
	assert.equal(page.pageToken, '2');
	const next = JSON.parse(await call('firebase.auth.users', { pageToken: page.pageToken }));
	assert.deepEqual(next.users.map((u) => u.uid), ['u3']);

	const created = JSON.parse(await call('firebase.auth.create', { email: 'new@example.com' }));
	assert.equal(created.created.email, 'new@example.com');
	assert.match(await call('firebase.auth.disable', { uid: 'u1' }), /Disabled user u1/);
	assert.equal(instances.auth.users[0].disabled, true);
	assert.ok(isError(await call('firebase.auth.disable', { uid: 'nobody' })));
});

test('auth create takes no password from the model', () => {
	const { byName } = setup({ readOnly: false });
	assert.equal(byName['firebase.auth.create'].input.properties.password, undefined);
	assert.equal(byName['firebase.auth.create'].input.additionalProperties, false);
});

test('realtime database get, set, delete and the path allow list', async () => {
	const { call, instances } = setup({ readOnly: false, databasePaths: ['/public'] });
	assert.deepEqual(JSON.parse(await call('firebase.database.get', { path: '/public' })), { motd: 'hi', count: 2 });
	assert.ok(isError(await call('firebase.database.get', { path: '/private' })));
	assert.ok(isError(await call('firebase.database.get', { path: '/' })));
	await call('firebase.database.set', { path: 'public/motd', value: 'hello' });
	assert.equal(instances.database.root.public.motd, 'hello');
	assert.ok(isError(await call('firebase.database.set', { path: '/public/motd', value: null })));
	assert.ok(isError(await call('firebase.database.set', { path: '/private/token', value: 'x' })));
	await call('firebase.database.delete', { path: '/public/count' });
	assert.equal(instances.database.root.public.count, undefined);
	assert.equal(instances.database.root.private.token, 't');
});

test('long outputs are truncated with a note', async () => {
	const instances = fakes();
	instances.firestore.docs.set('posts/big', { body: 'x'.repeat(5000) });
	const tool = firebaseTools({ instances, maxOutputChars: 200 }).find((t) => t.name === 'firebase.firestore.get');
	const result = await tool.run({ path: 'posts/big' }, context());
	assert.match(result, /\[truncated: \d+ characters in total, showing the first 200/);
	assert.ok(result.length < 400);
});

test('errors never carry private keys', async () => {
	const instances = fakes();
	instances.firestore.doc = () => ({
		get: async () => {
			throw new Error('bad credential -----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY----- in file');
		},
	});
	const tool = firebaseTools({ instances }).find((t) => t.name === 'firebase.firestore.get');
	const result = await tool.run({ path: 'posts/1' }, context());
	assert.ok(isError(result));
	assert.doesNotMatch(result.output, /MIIabc/);
	assert.match(result.output, /\[redacted\]/);
});

test('storage list, download inside cwd, upload, and the prefix allow list', async () => {
	const cwd = await mkdtemp(join(tmpdir(), 'ai-firebase-'));
	try {
		const { call, instances } = setup({ readOnly: false, storagePrefixes: ['uploads/'] });
		const listed = JSON.parse(await call('firebase.storage.list', { prefix: 'uploads/' }));
		assert.deepEqual(listed.files.map((f) => f.name), ['uploads/a.txt', 'uploads/sub/b.txt']);
		assert.equal(listed.files[0].size, 5);
		assert.ok(isError(await call('firebase.storage.list', {})));
		assert.ok(isError(await call('firebase.storage.list', { prefix: 'private/' })));

		assert.match(await call('firebase.storage.download', { path: 'uploads/a.txt' }, cwd), /Downloaded/);
		assert.equal(await readFile(join(cwd, 'a.txt'), 'utf8'), 'alpha');
		assert.ok(isError(await call('firebase.storage.download', { path: 'uploads/a.txt' }, cwd)), 'no overwrite by default');
		await call('firebase.storage.download', { path: 'uploads/sub/b.txt', to: 'out/deep/b.txt' }, cwd);
		assert.equal(await readFile(join(cwd, 'out/deep/b.txt'), 'utf8'), 'beta');
		assert.ok(isError(await call('firebase.storage.download', { path: 'private/c.txt' }, cwd)));

		await writeFile(join(cwd, 'local.txt'), 'delta');
		await call('firebase.storage.upload', { from: 'local.txt', path: 'uploads/local.txt' }, cwd);
		assert.equal(instances.storage.objects.get('uploads/local.txt'), 'delta');
		assert.ok(isError(await call('firebase.storage.upload', { from: 'local.txt', path: 'private/x.txt' }, cwd)));
		assert.ok(isError(await call('firebase.storage.upload', { from: 'local.txt', path: 'uploads/../private/x.txt' }, cwd)));
		assert.ok(isError(await call('firebase.storage.upload', { from: '../outside.txt', path: 'uploads/o.txt' }, cwd)));
	} finally {
		await rm(cwd, { recursive: true, force: true });
	}
});

test('downloads cannot escape the cwd', async () => {
	const root = await mkdtemp(join(tmpdir(), 'ai-firebase-'));
	const cwd = join(root, 'work');
	const outside = join(root, 'outside');
	await mkdir(cwd);
	await mkdir(outside);
	try {
		const { call } = setup();
		for (const to of ['../escape.txt', '../../escape.txt', join(outside, 'abs.txt'), '.', 'sub/../../escape.txt']) {
			const result = await call('firebase.storage.download', { path: 'uploads/a.txt', to }, cwd);
			assert.ok(isError(result), `refused ${to}`);
		}
		// A symlink inside cwd that points outside is refused too (skipped where links need admin rights).
		const linked = await symlink(outside, join(cwd, 'link'), 'junction').then(() => true, () => false);
		if (linked) {
			const result = await call('firebase.storage.download', { path: 'uploads/a.txt', to: 'link/x.txt' }, cwd);
			assert.ok(isError(result), 'refused through a link');
		}
		await assert.rejects(readFile(join(root, 'escape.txt')));
		await assert.rejects(readFile(join(outside, 'abs.txt')));
		await assert.rejects(readFile(join(outside, 'x.txt')));
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test('an agent reads Firestore and is refused a write without approval', async () => {
	const instances = fakes();
	const provider = scriptedProvider([
		toolStep('firebase.firestore.query', { collection: 'posts', orderBy: [{ field: 'votes', direction: 'desc' }], limit: 1 }),
		toolStep('firebase.firestore.delete', { path: 'posts/2' }),
		textStep('The top post is World. I could not delete it without your approval.'),
	]);
	const agent = createAgent({ name: 'firebase-test', provider, tools: firebaseTools({ instances, readOnly: false }) });
	const result = await agent.run('Find the top post and delete it.');
	assert.match(result.text, /top post is World/);

	const toolResults = result.events.filter((e) => e.type === 'tool_result');
	assert.equal(toolResults.length, 2);
	assert.match(JSON.stringify(toolResults[0]), /World/);
	assert.equal(toolResults[1].isError, true);
	assert.equal(instances.firestore.docs.has('posts/2'), true, 'the delete did not run');
	// The model saw the tool list with Firebase tools.
	assert.ok(provider.requests[0].tools.some((t) => t.name === 'firebase.firestore.query'));
});
