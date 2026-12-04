import { chromium, devices } from "playwright";

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext(devices["Pixel 7"]);
const page = await context.newPage();
const events = [];
page.on("console", (m) => events.push(`console.${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => events.push(`pageerror: ${e.message}`));

await page.goto("https://basin.davidettobong.workers.dev", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /connect wallet/i }).first().click();
await page.locator('.wallet-row[data-wallet="trust"]').click();

for (let i = 0; i < 6; i += 1) {
  await page.waitForTimeout(3000);
  const snap = await page.evaluate(() => {
    const out = [];
    function walk(root, depth) {
      if (!root || depth > 8) return;
      for (const el of root.querySelectorAll("*")) {
        const tag = el.tagName.toLowerCase();
        if (tag === "wui-button" || tag === "wui-link") {
          out.push({
            tag,
            text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60),
            disabledAttr: el.hasAttribute("disabled"),
            disabledProp: el.disabled,
            loading: el.loading,
            depth,
          });
        }
        if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
      }
    }
    walk(document.querySelector("w3m-modal")?.shadowRoot, 0);
    const w3m = document.querySelector("w3m-modal");
    return {
      out,
      modalStyle: w3m?.getAttribute("style"),
      bodyText: (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 200),
    };
  });
  console.log(`t=${(i + 1) * 3}s`, JSON.stringify(snap));
}
console.log(events.join("\n"));
await browser.close();
