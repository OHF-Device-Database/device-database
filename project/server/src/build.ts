declare const BUILD_HASH: string;

/** content hash of the bundle, injected by `build/server.ts`, `dev` when run unbundled (e.g. tests) */
export const BUILD = typeof BUILD_HASH === "undefined" ? "dev" : BUILD_HASH;
