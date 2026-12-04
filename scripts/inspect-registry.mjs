import { chromium, devices } from "playwright";

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext(devices["Pixel 7"]);
const page = await context.newPage();

page.on("response", async (res) => {
  const url = res.url();
  if (!/getWallets|wallet/i.test(url)) return;
  console.log("RESP", res.status(), url);
  if (!/getWallets/.test(url)) return;
  try {
    const json = await res.json();
    const list = json.listings || json.wallets || json.data || [];
    console.log("count", list.length, Object.keys(json));
    for (const w of list) {
      console.log(
        JSON.stringify({
          id: w.id,
          name: w.name,
          mobile_link: w.mobile_link,
          link_mode: w.link_mode,
          desktop_link: w.desktop_link,
          webapp_link: w.webapp_link,
          rdns: w.rdns,
        }),
      );
    }
  } catch (error) {
    console.log("parse failed", error.message);
  }
});

await page.goto("https://basin.davidettobong.workers.dev", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /connect wallet/i }).first().click();
await page.locator('.wallet-row[data-wallet="trust"]').click();
await page.waitForTimeout(8000);
await browser.close();
