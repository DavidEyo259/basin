# Basin Season 2

A responsive wallet-ownership verification interface built with Vite.

## Run

```bash
npm install
npm run dev
```

## Production build

```bash
npm run build
npm run preview
```

## Wallet verification

The app connects to injected EVM wallets, supports WalletConnect when
`VITE_WALLETCONNECT_PROJECT_ID` is configured, displays the connected address,
and requests only a readable `personal_sign` message.

Before verification, the app explains that the signature proves control of the
address and cannot move assets or grant approvals. The signature is recovered
with Viem and compared with the connected address. A wallet is marked verified
only after that cryptographic match succeeds.

Manual addresses follow the same signing flow and require the matching wallet
account to sign.

Never add private keys, recovery phrases, transaction methods, permits,
approvals, or asset transfers to this application.
