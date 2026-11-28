/**
 * The small surface of the Firebase Admin SDK that the tools use. The real SDK objects fit it, and tests
 * pass in-memory fakes through `options.services`.
 */

export type DocumentData = Record<string, unknown>;

export interface DocumentSnapshotLike {
	readonly id: string;
	readonly exists: boolean;
	data(): DocumentData | undefined;
}

export interface QuerySnapshotLike {
	readonly docs: DocumentSnapshotLike[];
}

export interface QueryLike {
	where(field: string, op: string, value: unknown): QueryLike;
	orderBy(field: string, direction?: 'asc' | 'desc'): QueryLike;
	limit(count: number): QueryLike;
	get(): Promise<QuerySnapshotLike>;
}

export interface DocumentReferenceLike {
	get(): Promise<DocumentSnapshotLike>;
	set(data: DocumentData, options?: { merge?: boolean }): Promise<unknown>;
	delete(): Promise<unknown>;
}

export interface FirestoreLike {
	doc(path: string): DocumentReferenceLike;
	collection(path: string): QueryLike;
}

export interface UserLike {
	uid: string;
	email?: string;
	displayName?: string;
	phoneNumber?: string;
	disabled: boolean;
	emailVerified: boolean;
	metadata?: { creationTime?: string; lastSignInTime?: string };
	providerData?: { providerId: string }[];
	customClaims?: Record<string, unknown>;
}

export interface AuthLike {
	listUsers(maxResults?: number, pageToken?: string): Promise<{ users: UserLike[]; pageToken?: string }>;
	createUser(properties: { email?: string; displayName?: string; emailVerified?: boolean; disabled?: boolean }): Promise<UserLike>;
	updateUser(uid: string, properties: { disabled?: boolean }): Promise<UserLike>;
}

export interface DataSnapshotLike {
	exists(): boolean;
	val(): unknown;
}

export interface DatabaseReferenceLike {
	get(): Promise<DataSnapshotLike>;
	set(value: unknown): Promise<unknown>;
	remove(): Promise<unknown>;
}

export interface DatabaseLike {
	ref(path: string): DatabaseReferenceLike;
}

export interface FileLike {
	readonly name: string;
	metadata?: { size?: string | number; contentType?: string; updated?: string };
	download(options: { destination: string }): Promise<unknown>;
}

export interface BucketLike {
	readonly name: string;
	getFiles(options: { prefix?: string; maxResults?: number; autoPaginate?: boolean }): Promise<[FileLike[], ...unknown[]]>;
	file(name: string): FileLike;
	upload(localPath: string, options: { destination: string }): Promise<unknown>;
}

/** Firebase services for the tools. Missing ones are created from the Admin SDK on first use. */
export interface FirebaseServices {
	firestore?: FirestoreLike;
	auth?: AuthLike;
	database?: DatabaseLike;
	storage?: BucketLike;
}
