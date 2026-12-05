const EVM_NETWORKS = {
  1: { name: "Ethereum", rpc: "https://cloudflare-eth.com" },
  10: { name: "Optimism", rpc: "https://mainnet.optimism.io" },
  56: { name: "BNB Smart Chain", rpc: "https://bsc-dataseed.bnbchain.org" },
  137: { name: "Polygon", rpc: "https://polygon-rpc.com" },
  8453: { name: "Base", rpc: "https://mainnet.base.org" },
  42161: { name: "Arbitrum", rpc: "https://arb1.arbitrum.io/rpc" },
  43114: { name: "Avalanche", rpc: "https://api.avax.network/ext/bc/C/rpc" },
};

// Wallet metadata follows the WalletConnect Explorer registry (mobile links) and each
// wallet's published deep-link documentation. Only documented link shapes are used.
export const WALLET_CATALOG = [
  {
    id: "trust",
    name: "Trust Wallet",
    short: "T",
    rdns: "com.trustwallet.app",
    injectedFlags: ["isTrust", "isTrustWallet"],
    inAppBrowser: /Trust\/|TrustWallet/i,
    mobile: { native: "trust://", universal: "https://link.trustwallet.com" },
    browser: (url) => `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(url)}`,
  },
  {
    id: "metamask",
    name: "MetaMask",
    short: "M",
    rdns: "io.metamask",
    injectedFlags: ["isMetaMask"],
    inAppBrowser: /MetaMask\/|MetaMaskMobile/i,
    mobile: { native: "metamask://", universal: "https://metamask.app.link" },
    browser: (url) => `https://metamask.app.link/dapp/${url.replace(/^https?:\/\//, "")}`,
  },
  {
    id: "coinbase",
    name: "Coinbase Wallet",
    short: "C",
    rdns: "com.coinbase.wallet",
    injectedFlags: ["isCoinbaseWallet"],
    inAppBrowser: /CoinbaseWallet/i,
    browser: (url) => `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url)}`,
  },
  {
    id: "okx",
    name: "OKX Wallet",
    short: "O",
    rdns: "com.okex.wallet",
    injectedFlags: ["isOkxWallet", "okxwallet"],
    inAppBrowser: /OKApp|OKX\//i,
    browser: (url) =>
      `https://web3.okx.com/download?deeplink=${encodeURIComponent(
        `okx://wallet/dapp/url?dappUrl=${encodeURIComponent(url)}`,
      )}`,
  },
  {
    id: "rabby",
    name: "Rabby",
    short: "R",
    rdns: "io.rabby",
    injectedFlags: ["isRabby"],
    inAppBrowser: /Rabby\//i,
    mobile: { native: "rabby://" },
  },
  {
    id: "rainbow",
    name: "Rainbow",
    short: "R",
    rdns: "me.rainbow",
    injectedFlags: ["isRainbow"],
    inAppBrowser: /Rainbow\//i,
    mobile: { native: "rainbow://", universal: "https://rnbwapp.com" },
  },
  {
    id: "binance",
    name: "Binance Wallet",
    short: "B",
    rdns: "com.binance.wallet",
    injectedFlags: ["isBinance"],
    inAppBrowser: /Binance\/|BNC\//i,
    mobile: { native: "bnc://app.binance.com/cedefi", universal: "https://app.binance.com/cedefi" },
  },
  {
    id: "safepal",
    name: "SafePal",
    short: "S",
    injectedFlags: ["isSafePal"],
    inAppBrowser: /SafePal\//i,
    mobile: { native: "safepalwallet://", universal: "https://link.safepal.io" },
  },
  {
    id: "phantom",
    name: "Phantom",
    short: "P",
    rdns: "app.phantom",
    injectedFlags: ["isPhantom"],
    inAppBrowser: /Phantom\//i,
    solana: true,
  },
  {
    id: "brave",
    name: "Brave Wallet",
    short: "B",
    rdns: "com.brave.wallet",
    injectedFlags: ["isBraveWallet"],
    inAppBrowser: /Brave\//i,
  },
];

export const WALLETCONNECT_ENTRY = {
  id: "walletconnect",
  name: "WalletConnect",
  short: "W",
  description: "Scan a QR code or copy a connection link for any WalletConnect wallet.",
};

export function isMobileEnvironment() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function chainName(chainId) {
  return EVM_NETWORKS[Number(chainId)]?.name || "";
}

export function parseChainId(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value) {
    return Number.parseInt(value, value.startsWith("0x") ? 16 : 10);
  }
  return Number.NaN;
}

function announceTarget() {
  return typeof window === "undefined" ? null : window;
}

/**
 * Collects EIP-6963 announcements and falls back to legacy injected flags.
 * Returns a Map keyed by wallet id with { provider, info }.
 */
export function discoverInjectedWallets({ timeout = 350 } = {}) {
  const found = new Map();
  const target = announceTarget();
  if (!target) return Promise.resolve(found);

  const onAnnounce = (event) => {
    const { info, provider } = event.detail || {};
    if (!info?.rdns || !provider) return;
    if (!found.has(info.rdns)) found.set(info.rdns, { provider, info });
  };
  target.addEventListener("eip6963:announceProvider", onAnnounce);
  target.dispatchEvent(new Event("eip6963:requestProvider"));

  return new Promise((resolve) => {
    setTimeout(() => {
      target.removeEventListener("eip6963:announceProvider", onAnnounce);
      const legacy = target.ethereum;
      if (legacy) {
        const flags = WALLET_CATALOG.find((wallet) =>
          (wallet.injectedFlags || []).some((flag) => legacy[flag]) ||
          (wallet.rdns && legacy.isMetaMask && wallet.rdns === "io.metamask"),
        );
        if (flags && !found.has(flags.rdns || flags.id)) {
          found.set(flags.rdns || flags.id, {
            provider: legacy,
            info: { name: flags.name, rdns: flags.rdns || flags.id, icon: "" },
          });
        } else if (!flags) {
          found.set("injected", {
            provider: legacy,
            info: { name: "Browser wallet", rdns: "injected", icon: "" },
          });
        }
      }
      resolve(found);
    }, timeout);
  });
}

export function findInjectedProvider(wallet, discovered) {
  if (!discovered) return null;
  if (wallet.rdns && discovered.has(wallet.rdns)) return discovered.get(wallet.rdns);
  for (const entry of discovered.values()) {
    const name = (entry.info?.name || "").toLowerCase();
    if (name.includes(wallet.name.toLowerCase().replace(" wallet", ""))) return entry;
  }
  return null;
}

/**
 * Opens a WalletConnect session and resolves the pairing URI as soon as it exists,
 * so the caller can enable an explicit, user-gesture "Open wallet" action.
 */
export async function createWalletConnectProvider({ projectId, metadata }) {
  const { EthereumProvider } = await import("@walletconnect/ethereum-provider");
  return EthereumProvider.init({
    projectId,
    chains: [1],
    optionalChains: Object.keys(EVM_NETWORKS).map(Number),
    showQrModal: false,
    metadata,
    rpcMap: Object.fromEntries(
      Object.entries(EVM_NETWORKS).map(([id, network]) => [id, network.rpc]),
    ),
  });
}

export function waitForPairingUri(provider, { timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("The WalletConnect relay did not return a pairing code in time."));
    }, timeout);
    const handler = (uri) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(uri);
    };
    provider.on("display_uri", handler);
    provider.__resolvePairingUri = handler;
  });
}

/**
 * True only inside the selected wallet's own in-app browser. Any other injected
 * provider belongs to a different wallet, so it must not answer for this one.
 */
export function isWalletInAppBrowser(wallet) {
  if (!wallet?.inAppBrowser) return false;
  const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent || "";
  return wallet.inAppBrowser.test(userAgent);
}

function joinDeepLink(base, path) {
  // Custom schemes such as `rabby://` must keep their `//` authority separator.
  if (/^[a-z][a-z0-9+.-]*:\/\/$/i.test(base)) return `${base}${path}`;
  return `${base.replace(/\/+$/, "")}/${path}`;
}

/**
 * WalletConnect deep link for a wallet. Universal links are preferred because they
 * fall back to the store when the app is missing; wallets that only document a
 * custom scheme still get a working link.
 */
export function buildWalletConnectDeepLink(wallet, uri, { universal = true } = {}) {
  const encoded = encodeURIComponent(uri);
  const base = (universal ? wallet?.mobile?.universal : "") || wallet?.mobile?.native;
  if (!base) return "";
  return joinDeepLink(base, `wc?uri=${encoded}`);
}

export function buildWalletBrowserLink(wallet, pageUrl = window.location.href) {
  return wallet?.browser ? wallet.browser(pageUrl) : "";
}

export function walletConnectionError(error, walletName) {
  const message = error?.message || "";
  if (error?.code === 4001 || /reject|denied|declined/i.test(message)) {
    return "Connection was rejected. No wallet was connected.";
  }
  if (/cancel|closed/i.test(message)) {
    return "Connection was cancelled. No wallet was connected.";
  }
  if (/timed out|timeout/i.test(message)) {
    return `${walletName} did not respond in time. Check the wallet and try again.`;
  }
  if (/relay|websocket|network|fetch|socket/i.test(message)) {
    return "The wallet connection service could not be reached. Check your network and try again.";
  }
  if (/no matching key|session/i.test(message)) {
    return "The saved wallet session expired. Reconnect the wallet to continue.";
  }
  return message || `Could not connect ${walletName}. Check that the wallet is available and try again.`;
}
