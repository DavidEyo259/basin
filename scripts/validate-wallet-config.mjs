import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectId = (process.env.VITE_REOWN_PROJECT_ID || "").trim();
if (!/^[\da-f]{32}$/i.test(projectId)) {
  throw new Error("VITE_REOWN_PROJECT_ID must be a valid 32-character Reown Project ID.");
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "src/app.js"), "utf8");
const viteConfig = fs.readFileSync(path.join(root, "vite.config.js"), "utf8");
const wrangler = fs.existsSync(path.join(root, "wrangler.toml"))
  ? fs.readFileSync(path.join(root, "wrangler.toml"), "utf8")
  : "";

const requiredConnectors = [
  "@reown/appkit",
  "@reown/appkit-adapter-ethers",
  "@reown/appkit-adapter-solana",
  "@reown/appkit-wallet-button",
];
for (const connector of requiredConnectors) {
  if (!app.includes(`import("${connector}")`)) {
    throw new Error(`Missing Reown integration import: ${connector}`);
  }
}
if (!app.includes("EthersAdapter") || !app.includes("SolanaAdapter")) {
  throw new Error("Reown EVM and Solana adapters must both be initialized.");
}
if (!app.includes("enableCoinbase: true")) {
  throw new Error("Coinbase Wallet must remain enabled in AppKit configuration.");
}
if (!viteConfig.includes("VITE_REOWN_PROJECT_ID") || !wrangler.includes("VITE_REOWN_PROJECT_ID")) {
  throw new Error("The Reown Project ID must be configured in Vite and Cloudflare build configuration.");
}

console.log("Wallet configuration validated.");
