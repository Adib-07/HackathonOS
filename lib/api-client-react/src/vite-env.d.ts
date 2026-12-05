/**
 * Ambient type for `import.meta.env` used by this client library.
 *
 * This package does not depend on `vite`, so it cannot reference
 * `vite/client` types. Declare only the keys it actually reads so the
 * library stays usable in any bundler (Vite, Expo, etc.) without pulling
 * in Vite's type declarations.
 */
interface ImportMetaEnv {
  readonly DEV?: boolean;
  readonly VITE_TEST_USER_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
