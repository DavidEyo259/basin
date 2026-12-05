import { test, expect } from "@playwright/test";
import { WALLET_CATALOG, buildWalletConnectDeepLink } from "../src/wallet.js";

const ADDRESS = "0x1111111111111111111111111111111111111111";
const OTHER_ADDRESS = "0x2222222222222222222222222222222222222222";
const TRUST_LINK = "https://link.trustwallet.com/**";

async function installMockWallet(page, { rdns, name, flags, address = ADDRESS }) {
  await page.addInitScript(
    ({ rdns, name, flags, address }) => {
      const listeners = new Map();
      const provider = {
        ...flags,
        async request({ method }) {
          if (method === "eth_requestAccounts" || method === "eth_accounts") {
            return [window.__mockAddress];
          }
          if (method === "eth_chainId") return window.__mockChainId;
          throw new Error(`Unsupported mock method ${method}`);
        },
        on(event, handler) {
          if (!listeners.has(event)) listeners.set(event, []);
          listeners.get(event).push(handler);
        },
        removeListener(event, handler) {
          const handlers = listeners.get(event) || [];
          listeners.set(event, handlers.filter((entry) => entry !== handler));
        },
      };
      window.__mockAddress = address;
      window.__mockChainId = "0x1";
      window.__emitMock = (event, payload) => {
        (listeners.get(event) || []).forEach((handler) => handler(payload));
      };
      window.ethereum = provider;
      const info = { uuid: `uuid-${rdns}`, name, icon: "data:image/svg+xml,", rdns };
      const announce = () =>
        window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info, provider } }));
      window.addEventListener("eip6963:requestProvider", announce);
      announce();
    },
    { rdns, name, flags, address },
  );
}

function collectFailures(page) {
  const failures = [];
  page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(`console.error: ${message.text()}`);
  });
  return failures;
}

test("loads and opens the wallet picker without page errors", async ({ page }) => {
  const failures = collectFailures(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /connect wallet/i }).first()).toBeVisible();
  await page.getByRole("button", { name: /connect wallet/i }).first().click();
  await expect(page.locator("#walletModalBackdrop")).toBeVisible();
  const rows = page.locator("#walletOptions .wallet-row");
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(8);
  await expect(page.locator('.wallet-row[data-wallet="trust"]')).toBeVisible();
  await page.locator("#modalCancel").click();
  await expect(page.locator("#walletModalBackdrop")).toBeHidden();
  expect(failures).toEqual([]);
});

test("connects a detected EIP-6963 wallet, tracks account and network changes, then disconnects", async ({ page }) => {
  const failures = collectFailures(page);
  await installMockWallet(page, { rdns: "io.metamask", name: "MetaMask", flags: { isMetaMask: true } });
  await page.goto("/");
  await page.getByRole("button", { name: /connect wallet/i }).first().click();
  const metamask = page.locator('.wallet-row[data-wallet="metamask"]');
  await expect(metamask).toContainText("Detected");
  await metamask.click();

  await expect(page.locator("#headerWallet")).toBeVisible();
  await expect(page.locator("#headerAddress")).toHaveText("0x1111…1111");
  await expect(page.locator("#connectionStatus")).toContainText("Connected: 0x1111…1111 on Ethereum");
  await expect(page.locator("#authScreen")).toBeVisible();

  await page.evaluate((next) => {
    window.__mockAddress = next;
    window.__emitMock("accountsChanged", [next]);
  }, OTHER_ADDRESS);
  await expect(page.locator("#headerAddress")).toHaveText("0x2222…2222");

  await page.evaluate(() => {
    window.__mockChainId = "0x89";
    window.__emitMock("chainChanged", "0x89");
  });
  await expect(page.locator("#connectionStatus")).toContainText("on Polygon");

  await page.evaluate(() => window.__emitMock("chainChanged", "0x2710"));
  await expect(page.locator("#connectionStatus")).toContainText("unsupported network 10000");

  await page.locator("#headerWallet").click();
  await expect(page.locator("#headerWallet")).toBeHidden();
  await expect(page.locator("#connectBtn")).toBeVisible();
  await expect(page.locator("#connectionStatus")).toHaveText("Connect a wallet to begin.");
  expect(failures).toEqual([]);
});

test("mobile Trust Wallet handoff opens the wallet without unloading the app", async ({ page, context, isMobile }) => {
  test.skip(!isMobile, "Mobile-only handoff behaviour");
  const failures = collectFailures(page);
  await context.route(TRUST_LINK, (route) => route.fulfill({ status: 200, body: "Trust Wallet" }));
  await page.goto("/");
  await page.getByRole("button", { name: /connect wallet/i }).first().click();
  await page.locator('.wallet-row[data-wallet="trust"]').click();

  const openButton = page.locator('#walletOptions .wallet-row[data-action="open"]');
  await expect(openButton).toBeEnabled({ timeout: 30000 });
  await expect(openButton).toContainText("Open Trust Wallet");
  await expect(page.locator("#walletModalStatus")).toContainText("Connection request ready");

  const [walletTab] = await Promise.all([
    context.waitForEvent("page", { timeout: 15000 }),
    openButton.click(),
  ]);
  await expect.poll(() => walletTab.url(), { timeout: 15000 }).toContain("/wc?uri=wc%3A");

  // The app tab must stay alive: a same-tab deep link unloaded Basin and destroyed the
  // pending WalletConnect pairing, which is what left the flow stuck.
  await expect(openButton).toHaveAttribute("target", "_blank");
  expect(await openButton.getAttribute("href")).toContain("/wc?uri=wc%3A");
  await expect(page).toHaveURL(/127\.0\.0\.1:4173\/$/);
  await expect(page.locator("#walletModalBackdrop")).toBeVisible();
  await expect(page.locator("#walletModalStatus")).toContainText("Waiting for Trust Wallet to approve");
  expect(failures).toEqual([]);
});

test("an injected wallet never answers for a different wallet choice", async ({ page }) => {
  const failures = collectFailures(page);
  await installMockWallet(page, { rdns: "io.metamask", name: "MetaMask", flags: { isMetaMask: true } });
  await page.goto("/");
  await page.getByRole("button", { name: /connect wallet/i }).first().click();
  await page.locator('.wallet-row[data-wallet="trust"]').click();

  // Trust Wallet was chosen, so the injected MetaMask provider must not connect silently.
  await expect(page.locator("#headerWallet")).toBeHidden();
  await expect(page.locator("#connectionStatus")).toHaveText("Connect an installed wallet to begin.");
  await expect(
    page.locator('#walletOptions .wallet-row[data-action="open"], #walletOptions .address-summary img'),
  ).toBeVisible({ timeout: 30000 });
  expect(failures).toEqual([]);
});

test("deep links keep universal links and fall back to documented custom schemes", async () => {
  const uri = "wc:8a5e5bdc-a0e4-47b0-9e1c-1d1f0a0f6f0e@2?relay-protocol=irn&symKey=abc";
  const trust = WALLET_CATALOG.find((wallet) => wallet.id === "trust");
  const rabby = WALLET_CATALOG.find((wallet) => wallet.id === "rabby");
  const brave = WALLET_CATALOG.find((wallet) => wallet.id === "brave");

  expect(buildWalletConnectDeepLink(trust, uri)).toBe(
    `https://link.trustwallet.com/wc?uri=${encodeURIComponent(uri)}`,
  );
  // Rabby documents only a custom scheme; it must not produce `rabby:/wc?uri=`.
  expect(buildWalletConnectDeepLink(rabby, uri)).toBe(`rabby://wc?uri=${encodeURIComponent(uri)}`);
  expect(buildWalletConnectDeepLink(brave, uri)).toBe("");
});

test("mobile Trust Wallet handoff can be cancelled without leaving the picker stuck", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Mobile-only handoff behaviour");
  await page.goto("/");
  await page.getByRole("button", { name: /connect wallet/i }).first().click();
  await page.locator('.wallet-row[data-wallet="trust"]').click();
  await expect(page.locator('#walletOptions .wallet-row[data-action="open"]')).toBeEnabled({ timeout: 30000 });

  // The handoff now stays on screen instead of navigating away, so cancelling it has to
  // close the modal and leave the picker usable rather than stuck on a pending request.
  await expect(page.locator("#walletModalStatus")).toContainText("Connection request ready");
  await page.locator("#modalCancel").click();
  await expect(page.locator("#walletModalBackdrop")).toBeHidden();
  await page.getByRole("button", { name: /connect wallet/i }).first().click();
  await expect(page.locator("#walletOptions .wallet-row").first()).toBeVisible();
  await expect(page.locator('.wallet-row[data-wallet="trust"]')).toBeEnabled();
});

test("desktop WalletConnect handoff renders a scannable QR code and copy action", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop-only QR handoff");
  const failures = collectFailures(page);
  await page.goto("/");
  await page.getByRole("button", { name: /connect wallet/i }).first().click();
  await page.locator('.wallet-row[data-wallet="trust"]').click();

  const qr = page.locator("#walletOptions .address-summary img");
  await expect(qr).toBeVisible({ timeout: 30000 });
  await expect(qr).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(page.locator("#walletModalStatus")).toContainText("Scan this QR code");
  await expect(page.getByRole("button", { name: "Copy connection link" })).toBeVisible();
  expect(failures).toEqual([]);
});
