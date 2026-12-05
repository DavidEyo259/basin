# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: wallet.spec.js >> an injected wallet never answers for a different wallet choice
- Location: tests/wallet.spec.js:135:1

# Error details

```
Error: expect(locator).toHaveText(expected) failed

Locator:  locator('#connectionStatus')
Expected: "Connect a wallet to begin."
Received: "Connect an installed wallet to begin."
Timeout:  20000ms

Call log:
  - Expect "toHaveText" locator('#connectionStatus') with timeout 20000ms
  - waiting for locator('#connectionStatus')
    43 × locator resolved to <p role="status" aria-live="polite" id="connectionStatus" class="card-description">Connect an installed wallet to begin.</p>
       - unexpected value "Connect an installed wallet to begin."

```

```yaml
- status: Connect an installed wallet to begin.
```

# Test source

```ts
  44  | }
  45  | 
  46  | function collectFailures(page) {
  47  |   const failures = [];
  48  |   page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`));
  49  |   page.on("console", (message) => {
  50  |     if (message.type() === "error") failures.push(`console.error: ${message.text()}`);
  51  |   });
  52  |   return failures;
  53  | }
  54  | 
  55  | test("loads and opens the wallet picker without page errors", async ({ page }) => {
  56  |   const failures = collectFailures(page);
  57  |   await page.goto("/");
  58  |   await expect(page.getByRole("button", { name: /connect wallet/i }).first()).toBeVisible();
  59  |   await page.getByRole("button", { name: /connect wallet/i }).first().click();
  60  |   await expect(page.locator("#walletModalBackdrop")).toBeVisible();
  61  |   const rows = page.locator("#walletOptions .wallet-row");
  62  |   await expect(rows.first()).toBeVisible();
  63  |   expect(await rows.count()).toBeGreaterThan(8);
  64  |   await expect(page.locator('.wallet-row[data-wallet="trust"]')).toBeVisible();
  65  |   await page.locator("#modalCancel").click();
  66  |   await expect(page.locator("#walletModalBackdrop")).toBeHidden();
  67  |   expect(failures).toEqual([]);
  68  | });
  69  | 
  70  | test("connects a detected EIP-6963 wallet, tracks account and network changes, then disconnects", async ({ page }) => {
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
> 144 |   await expect(page.locator("#connectionStatus")).toHaveText("Connect a wallet to begin.");
      |                                                   ^ Error: expect(locator).toHaveText(expected) failed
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
  171 |   await expect(page.locator("#walletModalBackdrop")).toBeHidden();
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