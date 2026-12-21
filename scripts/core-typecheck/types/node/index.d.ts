// Deliberately empty. Some libraries' declaration files (jszip's, for one) carry
// `/// <reference types="node" />`, which would otherwise load @types/node and declare Node's
// globals (`Buffer`, `process`, `MessageChannel` …) for every file the core check reaches.
// tsconfig.core.json's `typeRoots` points here, so that reference resolves to this file instead.
