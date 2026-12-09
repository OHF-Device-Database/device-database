import { createHash } from "node:crypto";
import { cpSync, realpathSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import esbuild, { type Plugin } from "esbuild";

import { externalDependencies, OUT_DIR } from "./base.ts";
import { formatNs } from "../src/utility/format.ts";


const BLUE = "\x1b[34m";
const END = "\x1b[0m";

// stands in for the content hash while it's computed over the output, as long as the hash so that inline source maps stay valid
const BUILD_HASH_PLACEHOLDER = "__build_hash";
const BUILD_HASH_LENGTH = BUILD_HASH_PLACEHOLDER.length;

export const copyPlugin = (
  source: string,
  destination: string,
): Plugin => ({
  name: "copy-static",
  setup(build) {
    build.onEnd(() => {
      const outDirectory = build.initialOptions.outdir!;

      const from = source;
      const to = join(outDirectory, destination);

      const fromDereferenced = realpathSync(from);

      cpSync(fromDereferenced, to, { recursive: true, dereference: true });
    });
  },
});

(async () => {
  console.log(`[${BLUE}server${END}] building...`);

  const start = process.hrtime.bigint();

  const outDirectory = join(resolve(OUT_DIR), "server");

  const result = await esbuild.build({
    entryPoints: [
      { out: "main", in: "src/entrypoint.ts" },
      { out: "main-nest", in: "src/entrypoint-nest.ts" },
      { out: "worker-database", in: "src/service/database/worker.ts" },
      { out: "repl", in: "src/repl.ts" },
      { out: "repl-nest", in: "src/repl-nest.ts" }
    ],
    platform: "node",
    format: "esm",
    bundle: true,
    sourcemap: "inline",
    metafile: true,
    external: externalDependencies(),
    outdir: outDirectory,
    outExtension: { ".js": ".mjs" },
    define: { BUILD_HASH: JSON.stringify(BUILD_HASH_PLACEHOLDER) },
    write: false,
    plugins: [copyPlugin("src/web/resource", "resource")]
  });

  const hasher = createHash("sha256");
  for (const { path, contents } of result.outputFiles.toSorted((a, b) => a.path.localeCompare(b.path))) {
    hasher.update(relative(outDirectory, path)).update(contents);
  }
  const hash = hasher.digest("hex").slice(0, BUILD_HASH_LENGTH);

  for (const { path, text } of result.outputFiles) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text.replaceAll(BUILD_HASH_PLACEHOLDER, hash));
  }

  await writeFile(join(resolve(OUT_DIR), "server", "meta.json"), JSON.stringify(result.metafile));

  console.log(`[${BLUE}server${END}] built <${hash}> in ${formatNs(process.hrtime.bigint() - start)}s`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
