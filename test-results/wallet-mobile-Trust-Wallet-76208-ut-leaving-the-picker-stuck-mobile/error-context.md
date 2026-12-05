# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: wallet.spec.js >> mobile Trust Wallet connection can be cancelled without leaving the picker stuck
- Location: tests/wallet.spec.js:165:1

# Error details

```
Error: expect(locator).toBeHidden() failed

Locator:  locator('#walletModalBackdrop')
Expected: hidden
Received: visible
Timeout:  20000ms

Call log:
  - Expect "toBeHidden" locator('#walletModalBackdrop') with timeout 20000ms
  - waiting for locator('#walletModalBackdrop')
    43 × locator resolved to <div class="modal-backdrop" id="walletModalBackdrop">…</div>
       - unexpected value "visible"

```

```yaml
- dialog "Choose a wallet":
  - paragraph: Wallets
  - heading "Choose a wallet" [level=2]
  - button "Close wallet selection": ×
  - link "Open Trust Wallet":
    - /url: https://link.trustwallet.com/wc?uri=wc%3A29bdedfe23eecf68c1c8dbefad787cf22d5e9f636e2246ae33a93c8728d6ad5a%402%3FexpiryTimestamp%3D1796484973%26relay-protocol%3Dirn%26symKey%3Dbfdf5c6e89525373dc4002c7fef1f134e8b00985fdf4d5b140c2c63ff782ec1b
  - button "Copy connection link"
  - status: Connection request ready. Open Trust Wallet and approve it. If the app does not open, copy the link below.
  - button "Cancel connection"
```

# Test source

```ts
  71  |   const failures = collectFailures(page);
  72  |   await installMockWallet(page, { rdns: "io.metamask", name: "MetaMask", flags: { isMetaMask: true } });
  73  |   await page.goto("/");
  74  |   await page.getByRole("button", { name: /connect wallet/i }).first().click();
  75  |   const metamask = page.locator('.wallet-row[data-wallet="metamask"]');
  76  |   await expect(metamask).toContainText("Detected");
  77  |   await metamask.click();
  78  | 
  79  |   await expect(page.locator("#headerWallet")).toBeVisible();
  80  |   await expect(page.locator("#headerAddress")).toHaveText("0x1111…1111");
  81  |   await expect(page.locator("#connectionStatus")).toContainText("Connected: 0x1111…1111 on Ethereum");
  82  |   await expect(page.locator("#authScreen")).toBeVisible();
  83  | 
  84  |   await page.evaluate((next) => {
  85  |     window.__mockAddress = next;
  86  |     window.__emitMock("accountsChanged", [next]);
  87  |   }, OTHER_ADDRESS);
  88  |   await expect(page.locator("#headerAddress")).toHaveText("0x2222…2222");
  89  | 
  90  |   await page.evaluate(() => {
  91  |     window.__mockChainId = "0x89";
  92  |     window.__emitMock("chainChanged", "0x89");
  93  |   });
  94  |   await expect(page.locator("#connectionStatus")).toContainText("on Polygon");
  95  | 
  96  |   await page.evaluate(() => window.__emitMock("chainChanged", "0x2710"));
  97  |   await expect(page.locator("#connectionStatus")).toContainText("unsupported network 10000");
  98  | 
  99  |   await page.locator("#headerWallet").click();
  100 |   await expect(page.locator("#headerWallet")).toBeHidden();
  101 |   await expect(page.locator("#connectBtn")).toBeVisible();
  102 |   await expect(page.locator("#connectionStatus")).toHaveText("Connect a wallet to begin.");
  103 |   expect(failures).toEqual([]);
  104 | });
  105 | 
  106 | test("mobile Trust Wallet handoff opens the wallet without unloading the app", async ({ page, context, isMobile }) => {
  107 |   test.skip(!isMobile, "Mobile-only handoff behaviour");
  108 |   const failures = collectFailures(page);
  109 |   await context.route(TRUST_LINK, (route) => route.fulfill({ status: 200, body: "Trust Wallet" }));
  110 |   await page.goto("/");
  111 |   await page.getByRole("button", { name: /connect wallet/i }).first().click();
  112 |   await page.locator('.wallet-row[data-wallet="trust"]').click();
  113 | 
  114 |   const openButton = page.locator('#walletOptions .wallet-row[data-action="open"]');
  115 |   await expect(openButton).toBeEnabled({ timeout: 30000 });
  116 |   await expect(openButton).toContainText("Open Trust Wallet");
  117 |   await expect(page.locator("#walletModalStatus")).toContainText("Connection request ready");
  118 | 
  119 |   const [walletTab] = await Promise.all([
  120 |     context.waitForEvent("page", { timeout: 15000 }),
  121 |     openButton.click(),
  122 |   ]);
  123 |   await expect.poll(() => walletTab.url(), { timeout: 15000 }).toContain("/wc?uri=wc%3A");
  124 | 
  125 |   // The app tab must stay alive: a same-tab deep link unloaded Basin and destroyed the
  126 |   // pending WalletConnect pairing, which is what left the flow stuck.
  127 |   await expect(openButton).toHaveAttribute("target", "_blank");
  128 |   expect(await openButton.getAttribute("href")).toContain("/wc?uri=wc%3A");
  129 |   await expect(page).toHaveURL(/127\.0\.0\.1:4173\/$/);
  130 |   await expect(page.locator("#walletModalBackdrop")).toBeVisible();
  131 |   await expect(page.locator("#walletModalStatus")).toContainText("Waiting for Trust Wallet to approve");
  132 |   expect(failures).toEqual([]);
  133 | });
  134 | 
  135 | test("an injected wallet never answers for a different wallet choice", async ({ page }) => {
  136 |   const failures = collectFailures(page);
  137 |   await installMockWallet(page, { rdns: "io.metamask", name: "MetaMask", flags: { isMetaMask: true } });
  138 |   await page.goto("/");
  139 |   await page.getByRole("button", { name: /connect wallet/i }).first().click();
  140 |   await page.locator('.wallet-row[data-wallet="trust"]').click();
  141 | 
  142 |   // Trust Wallet was chosen, so the injected MetaMask provider must not connect silently.
  143 |   await expect(page.locator("#headerWallet")).toBeHidden();
  144 |   await expect(page.locator("#connectionStatus")).toHaveText("Connect a wallet to begin.");
  145 |   await expect(
  146 |     page.locator('#walletOptions .wallet-row[data-action="open"], #walletOptions .address-summary img'),
  147 |   ).toBeVisible({ timeout: 30000 });
  148 |   expect(failures).toEqual([]);
  149 | });
  150 | 
  151 | test("deep links keep universal links and fall back to documented custom schemes", async () => {
  152 |   const uri = "wc:8a5e5bdc-a0e4-47b0-9e1c-1d1f0a0f6f0e@2?relay-protocol=irn&symKey=abc";
  153 |   const trust = WALLET_CATALOG.find((wallet) => wallet.id === "trust");
  154 |   const rabby = WALLET_CATALOG.find((wallet) => wallet.id === "rabby");
  155 |   const brave = WALLET_CATALOG.find((wallet) => wallet.id === "brave");
  156 | 
  157 |   expect(buildWalletConnectDeepLink(trust, uri)).toBe(
  158 |     `https://link.trustwallet.com/wc?uri=${encodeURIComponent(uri)}`,
  159 |   );
  160 |   // Rabby documents only a custom scheme; it must not produce `rabby:/wc?uri=`.
  161 |   expect(buildWalletConnectDeepLink(rabby, uri)).toBe(`rabby://wc?uri=${encodeURIComponent(uri)}`);
  162 |   expect(buildWalletConnectDeepLink(brave, uri)).toBe("");
  163 | });
  164 | 
  165 | test("mobile Trust Wallet connection can be cancelled without leaving the picker stuck", async ({ page, isMobile }) => {
  166 |   test.skip(!isMobile, "Mobile-only handoff behaviour");
  167 |   await page.goto("/");
  168 |   await page.getByRole("button", { name: /connect wallet/i }).first().click();
  169 |   await page.locator('.wallet-row[data-wallet="trust"]').click();
  170 |   await expect(page.locator('#walletOptions .wallet-row[data-action="open"]')).toBeEnabled({ timeout: 30000 });
> 171 |   await expect(page.locator("#walletModalBackdrop")).toBeHidden();
      |                                                      ^ Error: expect(locator).toBeHidden() failed
  172 |   await page.getByRole("button", { name: /connect wallet/i }).first().click();
  173 |   await expect(page.locator("#walletOptions .wallet-row").first()).toBeVisible();
  174 |   await expect(page.locator('.wallet-row[data-wallet="trust"]')).toBeEnabled();
  175 | });
  176 | 
  177 | test("desktop WalletConnect handoff renders a scannable QR code and copy action", async ({ page, isMobile }) => {
  178 |   test.skip(isMobile, "Desktop-only QR handoff");
  179 |   const failures = collectFailures(page);
  180 |   await page.goto("/");
  181 |   await page.getByRole("button", { name: /connect wallet/i }).first().click();
  182 |   await page.locator('.wallet-row[data-wallet="trust"]').click();
  183 | 
  184 |   const qr = page.locator("#walletOptions .address-summary img");
  185 |   await expect(qr).toBeVisible({ timeout: 30000 });
  186 |   await expect(qr).toHaveAttribute("src", /^data:image\/png;base64,/);
  187 |   await expect(page.locator("#walletModalStatus")).toContainText("Scan this QR code");
  188 |   await expect(page.getByRole("button", { name: "Copy connection link" })).toBeVisible();
  189 |   expect(failures).toEqual([]);
  190 | });
  191 | 
```