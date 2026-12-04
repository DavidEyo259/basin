import { chromium, devices } from "playwright";

const target = process.argv[2] || "https://basin.davidettobong.workers.dev";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ ...devices["Pixel 7"] });
const page = await context.newPage();
const events = [];
page.on("console", (m) => events.push(`console.${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => events.push(`pageerror: ${e.message}`));
page.on("requestfailed", (r) => events.push(`requestfailed: ${r.url()} :: ${r.failure()?.errorText}`));
page.on("websocket", (ws) => {
  events.push(`websocket: ${ws.url()}`);
  ws.on("socketerror", (e) => events.push(`ws-error: ${ws.url()} :: ${e}`));
});

await page.goto(target, { waitUntil: "networkidle" });
await page.getByRole("button", { name: /connect wallet/i }).first().click();
await page.locator('.wallet-row[data-wallet="trust"]').click();

for (let i = 0; i < 8; i += 1) {
  await page.waitForTimeout(2500);
  const snap = await page.evaluate(() => {
    const root = document.querySelector("w3m-modal")?.shadowRoot;
    const buttons = [];
    const links = [];
    (function walk(node, depth) {
      if (!node || depth > 10) return;
      for (const el of node.querySelectorAll?.("*") || []) {
        const tag = el.tagName.toLowerCase();
        if (tag === "wui-button") {
          buttons.push({
            text: (el.textContent || "").replace(/\s+/g, " ").trim(),
            disabled: el.disabled === true || el.hasAttribute("disabled"),
            loading: el.loading === true,
            depth,
          });
        }
        if (tag === "wui-link" || tag === "a") {
          links.push({
            tag,
            text: (el.textContent || "").replace(/\s+/g, " ").trim(),
            href: el.href || el.getAttribute("href") || null,
          });
        }
        if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
      }
    })(root, 0);
    return { buttons, links, text: (root?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 220) };
  });
  console.log(`t=${(i + 1) * 2.5}s`, JSON.stringify(snap));
}
console.log("--- events ---\n" + events.join("\n"));
await browser.close();
