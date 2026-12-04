import { chromium, devices } from "playwright";

const target = process.argv[2] || "https://basin.davidettobong.workers.dev";

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  ...devices["Pixel 7"],
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
});
const page = await context.newPage();

const events = [];
page.on("console", (msg) => events.push(`console.${msg.type()}: ${msg.text()}`));
page.on("pageerror", (err) => events.push(`pageerror: ${err.message}`));
page.on("requestfailed", (req) =>
  events.push(`requestfailed: ${req.url()} :: ${req.failure()?.errorText}`),
);
page.on("websocket", (ws) => {
  events.push(`websocket: ${ws.url()}`);
  ws.on("socketerror", (e) => events.push(`ws-error: ${ws.url()} :: ${e}`));
  ws.on("close", () => events.push(`ws-close: ${ws.url()}`));
});

await page.goto(target, { waitUntil: "networkidle" });
console.log("title:", await page.title());

// open Basin wallet selector
await page.getByRole("button", { name: /connect wallet/i }).first().click();
await page.waitForSelector("#walletModalBackdrop:not([hidden])");
console.log("modal open, rows:", await page.locator(".wallet-row").count());

await page.locator('.wallet-row[data-wallet="trust"]').click();

// wait for Reown modal to attach
const modal = page.locator("w3m-modal");
await modal.waitFor({ state: "attached", timeout: 30000 }).catch(() => {
  console.log("w3m-modal did not attach");
});

for (let i = 0; i < 12; i += 1) {
  await page.waitForTimeout(2500);
  const snapshot = await page.evaluate(() => {
    const w3m = document.querySelector("w3m-modal");
    const root = w3m?.shadowRoot;
    if (!root) return { attached: false };
    const router = root.querySelector("w3m-router");
    const view = router?.shadowRoot?.firstElementChild;
    const text = (root.textContent || "").replace(/\s+/g, " ").trim().slice(0, 400);
    const buttons = [...root.querySelectorAll("wui-button")].map((b) => ({
      text: (b.textContent || "").replace(/\s+/g, " ").trim(),
      disabled: b.hasAttribute("disabled") || b.disabled === true,
    }));
    return {
      attached: true,
      view: view?.tagName?.toLowerCase(),
      text,
      buttons,
    };
  });
  console.log(`t=${(i + 1) * 2.5}s`, JSON.stringify(snapshot));
}

console.log("--- events ---");
console.log(events.join("\n"));
await page.screenshot({ path: "repro-trustwallet.png", fullPage: false });
await browser.close();
