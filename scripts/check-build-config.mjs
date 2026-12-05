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

const EXPECTED_PROJECT_ID = "e91e29e5aeac7888a71f184e167291fd";
const hasProjectId = bundle.includes(EXPECTED_PROJECT_ID);

if (!hasProjectId) {
  console.error(
    "FAIL: the built bundle contains no 32-hex WalletConnect project id.\n" +
      "A deployed container build without .env would break every wallet connection.\n" +
      "Keep the DEFAULT_PROJECT_ID fallback in src/app.js.",
  );
  process.exit(1);
}

console.log(
  `OK: bundle inlines project id ${EXPECTED_PROJECT_ID.slice(0, 8)}… (${files.length} chunks checked)`,
);
