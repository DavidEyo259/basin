import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectId = (process.env.VITE_REOWN_PROJECT_ID || "").trim();
if (!/^[\da-f]{32}$/i.test(projectId)) {
  throw new Error("VITE_REOWN_PROJECT_ID must be a valid 32-character WalletConnect Project ID.");
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const app = read("src/app.js");
const wallet = read("src/wallet.js");
const viteConfig = read("vite.config.js");
const wrangler = fs.existsSync(path.join(root, "wrangler.toml")) ? read("wrangler.toml") : "";

if (app.includes("@reown/")) {
  throw new Error("Reown AppKit imports must not return to the wallet connection path.");
}
if (!app.includes('from "./wallet.js"') || !app.includes("createWalletConnectProvider")) {
  throw new Error("The app must connect through the WalletConnect provider in src/wallet.js.");
}
for (const capability of ["eip6963:announceProvider", "walletconnect/ethereum-provider", "wc?uri="]) {
  if (!wallet.includes(capability)) {
    throw new Error(`Missing wallet capability: ${capability}`);
  }
}
if (!viteConfig.includes("VITE_REOWN_PROJECT_ID") || !wrangler.includes("VITE_REOWN_PROJECT_ID")) {
  throw new Error("The WalletConnect Project ID must be configured in Vite and Cloudflare build configuration.");
}

console.log("Wallet configuration validated.");
