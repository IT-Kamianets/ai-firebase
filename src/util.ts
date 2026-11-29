import { realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { ToolOutput } from '@wawjs/ai-core';

/** Splits a Firestore or Realtime Database path into segments, refusing empty and dot segments. */
export function segments(path: string): string[] {
	const parts = path.split('/').filter((part) => part !== '');
	for (const part of parts) {
		if (part === '.' || part === '..') throw new Error(`path "${path}" must not contain "." or ".." segments`);
	}
	return parts;
}

/**
 * True when `path` is inside one of the allowed paths, segment by segment: `users` allows `users/7` and
 * `users/7/orders/1`, but not `users-old`. No allow list means everything is allowed.
 */
export function allowedPath(path: string, allow: readonly string[] | undefined): boolean {
	if (!allow) return true;
	const parts = segments(path);
	return allow.some((entry) => {
		const prefix = segments(entry);
		return prefix.every((part, i) => parts[i] === part);
	});
}

/** True when a Storage object name or prefix starts with one of the allowed prefixes. */
export function allowedPrefix(name: string, allow: readonly string[] | undefined): boolean {
	if (!allow) return true;
	if (name.split('/').some((part) => part === '..')) return false;
	return allow.some((prefix) => name.startsWith(prefix));
}

/** Resolves a local path inside `cwd`. Throws when it would land outside, including through symlinks. */
export async function insideCwd(cwd: string, path: string): Promise<string> {
	const root = resolve(cwd);
	const target = resolve(root, path);
	const check = (from: string, to: string) => {
		const rel = relative(from, to);
		if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
			throw new Error(`local path "${path}" must be a file inside the agent's folder`);
		}
	};
	check(root, target);
	// Follow symlinks of the deepest folder that exists, so a link inside cwd cannot point outside.
	const realRoot = await realpath(root);
	let folder = dirname(target);
	for (;;) {
		try {
			const real = await realpath(folder);
			const rest = relative(folder, target);
			check(realRoot, resolve(real, rest));
			return target;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
			folder = dirname(folder);
		}
	}
}

/** Converts Firestore values (Timestamp, DocumentReference, bytes) to plain JSON. */
function plain(_key: string, value: unknown): unknown {
	if (value && typeof value === 'object') {
		const v = value as Record<string, unknown>;
		if (typeof v.toDate === 'function') return (v.toDate as () => Date)().toISOString();
		if (typeof v.path === 'string' && typeof v.id === 'string' && 'parent' in v && 'firestore' in v) return { ref: v.path };
		if (typeof v.latitude === 'number' && typeof v.longitude === 'number') return { latitude: v.latitude, longitude: v.longitude };
		if (value instanceof Uint8Array) return `(${value.byteLength} bytes)`;
	}
	if (typeof value === 'bigint') return value.toString();
	return value;
}

/** Compact JSON for the model, cut at `max` characters with a note. */
export function output(value: unknown, max: number): string {
	const text = JSON.stringify(value, plain) ?? 'null';
	if (text.length <= max) return text;
	return `${text.slice(0, max)}\n[truncated: ${text.length} characters in total, showing the first ${max}. Narrow the request.]`;
}

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g;

/** An error for the model, with anything that looks like a private key removed. */
export function failure(error: unknown): ToolOutput {
	const message = error instanceof Error ? error.message : String(error);
	return { output: message.replace(PRIVATE_KEY, '[redacted]'), isError: true };
}

export const refused = (message: string): ToolOutput => ({ output: message, isError: true });
