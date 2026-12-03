# Basin Season 2

A responsive Basin Season 2 wallet and rewards interface built with Vite. Wallet ownership is verified using a readable `personal_sign` message. Rewards and eligibility are never simulated; they require a trusted Basin API.

## Run

```bash
npm install
cp -n .env.example .env
npm run dev
```

Set `VITE_REOWN_PROJECT_ID` in `.env` or the deployment build environment for WalletConnect and supported wallet connections. Vite validates that it is configured before starting a build and embeds it in the production bundle; deployments must provide it at build time. Set `VITE_API_BASE_URL` to the HTTPS origin of the Basin API (HTTP is accepted only for localhost). These are public frontend configuration values; never place private API credentials in `VITE_*` variables.

Cloudflare Pages builds use `wrangler.toml` to expose `VITE_REOWN_PROJECT_ID` to the Vite build. For dashboard-managed builds, the variable may also be set under the project environment settings; the local `.env` is intentionally not deployed.

## Production

```bash
npm run build
npm run preview
npm run deploy -- --project-name <cloudflare-pages-project-name>
```

Configure Cloudflare Pages to use `npm run deploy -- --project-name <cloudflare-pages-project-name>` as its deploy command. Do not use `wrangler deploy`, which targets Workers rather than Pages.

## Wallet and session safety

The interface uses Reown's wallet-specific connectors for WalletConnect, MetaMask, Trust Wallet, Coinbase Wallet, Phantom, Rainbow, Binance Wallet, and OKX Wallet, including supported injected-provider and mobile deep-link flows. It validates the active EVM network, requests a signature only after the user chooses **Sign message**, and locally recovers the signer address. A manually entered address still requires its matching wallet to sign. Signatures never authorize transactions, transfers, token approvals, or contract permissions. Private keys and recovery phrases are never requested or stored.

When a rewards API is configured, the browser first requests a one-time challenge and then submits the signed message for server-side verification. The returned short-lived session token remains in memory only. A local signature by itself is not treated as Basin rewards eligibility.

## Required Basin API

The frontend expects these HTTPS endpoints. They must authenticate requests, validate data on the server, enforce one-time expiring nonces, and make task rewards idempotent.

Numbers and records in the response examples below describe the API schema only; they are never frontend defaults.

- `GET /api/auth/challenge?address=0x…` returns `{ "nonce": "..." }`. Bind the nonce to the requested address and expire it quickly.
- `POST /api/auth/verify` accepts `{ "address", "nonce", "message", "signature" }`; validate the canonical Basin message, request origin, nonce and recovered EVM signer. Return `{ "accessToken": "short-lived-session-token" }` only after verification.
- `GET /api/rewards?address=0x…` returns `{ "points": 0, "completedTasks": 0, "totalTasks": 0, "eligibility": null, "availableRewards": [{ "name": "...", "description": "...", "value": "..." }] }`. The example values describe the schema only; the UI does not use them as defaults.
- `GET /api/tasks?address=0x…` returns `{ "tasks": [{ "id": "...", "title": "...", "description": "...", "rewardPoints": 0, "status": "available" }] }`. Status must be `available` or `completed`.
- `POST /api/tasks/{id}/verify` verifies completion on the server and returns `{ "status": "completed" }` only after authoritative validation. Duplicate requests must not award duplicate rewards.
- `GET /api/leaderboard` returns `{ "entries": [{ "rank": 1, "participant": "...", "points": 0 }] }`.

All private-data and task endpoints must require the bearer session issued by the verification endpoint. Restrict CORS to the production site, rate-limit requests, and do not trust client-supplied points, completion status, rank, or eligibility.

Until these backend endpoints are configured, rewards, tasks, balances, and eligibility remain explicitly unavailable. Wallet ownership verification can still be checked locally, but does not create a rewards session.
