/**
 * ai-firebase: Firebase tools: Authentication, Firestore, Realtime Database and Cloud Storage.
 *
 * Part of the IT Kamianets AI Framework (AI ITKP), https://ai.itkamianets.com/packages/ai-firebase
 */

/** The npm name of this package. */
export const packageName = '@wawjs/ai-firebase';

export { firebaseTools, type FirebaseService, type FirebaseToolsOptions } from './tools.js';
export { resolveApp, type AppOptions, type FirebaseCredentials } from './app.js';
export type * from './services.js';
