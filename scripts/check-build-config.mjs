/**
 * Regression guard for the deployed bundle.
 *
 * A container build has no .env file, so VITE_REOWN_PROJECT_ID is absent and Vite
 * inlines an empty value unless the source provides a fallback. That shipped a build
 * where every WalletConnect attempt failed with "needs a valid VITE_REOWN_PROJECT_ID",
 * which looked like the wallet button being broken. Fail the check if the built bundle
 * has no 32-hex project id inlined.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const DIST = new URL("../dist/assets/", import.meta.url).pathname;

let files;
try {
  files = (await readdir(DIST)).filter((name) => name.endsWith(".js"));
} catch (error) {
  console.error(`FAIL: no built assets at ${DIST} (${error.message}). Run npm run build first.`);
  process.exit(1);
}

let bundle = "";
for (const name of files) bundle += await readFile(join(DIST, name), "utf8");

const projectId = bundle.match(/["']([0-9a-f]{32})["']/i);
const fatalGuard = bundle.includes("needs a valid VITE_REOWN_PROJECT_ID");

if (!projectId) {
  console.error(
    "FAIL: the built bundle contains no 32-hex WalletConnect project id.\n" +
      "A deployed container build without .env would break every wallet connection.\n" +
      "Keep the DEFAULT_PROJECT_ID fallback in src/app.js.",
  );
  process.exit(1);
}

if (fatalGuard && !projectId) {
  console.error("FAIL: bundle ships the missing-project-id error path without a fallback id.");
  process.exit(1);
}

console.log(`OK: bundle inlines project id ${projectId[1].slice(0, 8)}… (${files.length} chunks checked)`);
