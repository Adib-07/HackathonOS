import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import { access, readdir, rm, rename, stat, writeFile } from "node:fs/promises";

// Plugins may use `require` to resolve dependencies
globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

async function pathExists(dir) {
  try {
    await access(dir);
    return true;
  } catch {
    return false;
  }
}

async function buildAll() {
  const distDir = path.resolve(artifactDir, "dist");
  // Unique per-process staging/old dirs so concurrent builds never
  // clobber each other's staging trees.
  const uniqueSuffix = `${process.pid}-${Date.now()}`;
  const stagingDir = path.resolve(artifactDir, `dist.staging-${uniqueSuffix}`);
  const oldDir = path.resolve(artifactDir, `dist.old-${uniqueSuffix}`);

  // Remove staging/old trees left behind by long-dead builds. Anything
  // younger than a minute might belong to a concurrent build, so leave
  // it alone.
  for (const entry of await readdir(artifactDir)) {
    if (/^dist\.(staging|old)-/.test(entry)) {
      const stale = path.resolve(artifactDir, entry);
      const { mtimeMs } = await stat(stale).catch(() => ({ mtimeMs: 0 }));
      if (Date.now() - mtimeMs > 60_000) {
        await rm(stale, { recursive: true, force: true });
      }
    }
  }

  // Build into a staging directory first so dist/ never disappears while
  // other processes (e.g. parallel test workers importing dist/app.mjs)
  // are reading from it. dist/ is left untouched until the new bundle is
  // fully written.
  await rm(stagingDir, { recursive: true, force: true });

  const isProduction = process.env.NODE_ENV === "production";
  const isVercel = process.env.VERCEL === "1";

  // On Vercel, only build app.mjs (the serverless function entry point)
  // index.mjs is the local development server entry and is not used on Vercel
  const entryPoints = isVercel
    ? { app: path.resolve(artifactDir, "src/app.ts") }
    : {
        index: path.resolve(artifactDir, "src/index.ts"),
        app: path.resolve(artifactDir, "src/app.ts"),
      };

  const result = await esbuild({
    entryPoints,
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: stagingDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    // Some packages may not be bundleable, so we externalize them, we can add more here as needed.
    // Some of the packages below may not be imported or installed, but we're adding them in case they are in the future.
    // Examples of unbundleable packages:
    // - uses native modules and loads them dynamically (e.g. sharp)
    // - use path traversal to read files (e.g. @google-cloud/secret-manager loads sibling .proto files)
    external: [
      "*.node",
      "sharp",
      "better-sqlite3",
      "sqlite3",
      "canvas",
      "bcrypt",
      "argon2",
      "fsevents",
      "re2",
      "farmhash",
      "xxhash-addon",
      "bufferutil",
      "utf-8-validate",
      "ssh2",
      "cpu-features",
      "dtrace-provider",
      "isolated-vm",
      "lightningcss",
      "pg-native",
      "oracledb",
      "mongodb-client-encryption",
      "nodemailer",
      "handlebars",
      "knex",
      "typeorm",
      "protobufjs",
      "onnxruntime-node",
      "@tensorflow/*",
      "@prisma/client",
      "@mikro-orm/*",
      "@grpc/*",
      "@swc/*",
      "@aws-sdk/*",
      "@azure/*",
      "@opentelemetry/*",
      "@google-cloud/*",
      "@google/*",
      "googleapis",
      "firebase-admin",
      "@parcel/watcher",
      "@sentry/profiling-node",
      "@tree-sitter/*",
      "aws-sdk",
      "classic-level",
      "dd-trace",
      "ffi-napi",
      "grpc",
      "hiredis",
      "kerberos",
      "leveldown",
      "miniflare",
      "mysql2",
      "newrelic",
      "odbc",
      "piscina",
      "realm",
      "ref-napi",
      "rocksdb",
      "sass-embedded",
      "sequelize",
      "serialport",
      "snappy",
      "tinypool",
      "usb",
      "workerd",
      "wrangler",
      "zeromq",
      "zeromq-prebuilt",
      "playwright",
      "puppeteer",
      "puppeteer-core",
      "electron",
      // pino-pretty is a devDependency, should not be bundled in production
      "pino-pretty",
    ],
    sourcemap: isProduction ? false : "linked",
    // No pino transport in production = no worker threads needed
    // Removed esbuild-plugin-pino to avoid generating pino-worker.mjs, pino-pretty.mjs, etc.
    // Make sure packages that are cjs only (e.g. express) but are bundled continue to work in our esm output file
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
    `,
    },
    metafile: true,
  });

  if (result.metafile) {
    await writeFile(
      path.resolve(stagingDir, "metafile.json"),
      JSON.stringify(result.metafile, null, 2),
    );
  }

  // Swap the staging tree into dist/. The previous dist is only moved
  // aside now that the new bundle is complete, so dist/ is absent for at
  // most the instant between the two renames. Retry a few times in case
  // a concurrent build swapped a fresh dist in between our checks. On
  // failure, restore the previous dist so a failed build never leaves
  // the tree missing.
  let swapped = false;
  let lastErr;
  for (let attempt = 0; attempt < 3 && !swapped; attempt++) {
    try {
      if (await pathExists(distDir)) {
        await rename(distDir, oldDir);
      }
      await rename(stagingDir, distDir);
      swapped = true;
    } catch (err) {
      lastErr = err;
      // A concurrent build may have created dist/ or dist.old/ since our
      // check; clear our displaced tree before the next attempt.
      await rm(oldDir, { recursive: true, force: true }).catch(() => {});
    }
  }
  if (!swapped) {
    if (await pathExists(oldDir)) {
      await rename(oldDir, distDir).catch(() => {});
    }
    throw lastErr;
  }

  if (await pathExists(oldDir)) {
    await rm(oldDir, { recursive: true, force: true });
  }
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
