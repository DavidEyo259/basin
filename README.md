# Basin Airdrop — Season 2

A mobile-first, single-column airdrop interface built with plain HTML, CSS and JavaScript.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Markup: header, hero, coin artwork, allocation card, CTA, trust row, recent claims, footer |
| `styles.css` | Design tokens, layout, gradients, glow effects, animations, responsive rules |
| `app.js` | Countdown timer, live claims ticker, wallet counter, wallet connection flow |

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
npx serve .
```

## Behaviour

- **Countdown** — starts at `06:12:44`, persists its deadline in `localStorage`, and resets when it reaches zero.
- **Recent claims** — rotates through a list of claims every ~5s with a fade-in.
- **Wallets checked** — counts up to `41,203` on load, then ticks upward slowly.
- **Connect wallet** — uses `window.ethereum` when available (`eth_requestAccounts`), then switches the button to a claim state. Without an injected wallet, a toast explains what is required.

## Design notes

- Single column, max width 480px, optimised for a 420px viewport.
- Palette: near-black navy background, electric blue (`#2f7dff` → `#0b4fe0`) accents, white type.
- All artwork (coin, orbit rings, pedestal, gift box, icons) is CSS/SVG — no image assets.
- Respects `prefers-reduced-motion`.
