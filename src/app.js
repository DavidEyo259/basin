let selectedAddress = "";
let provider = null;
let connectionPending = false;
let previousFocus = null;
let sessionToken = "";
let appKit = null;
let coreHelperUtil = null;
let walletButton = null;
let walletButtonReadyPromise = null;
let walletKitPromise = null;
let walletKitReady = false;
let walletConnectReady = false;
let walletPreparationPromise = null;
let mobileWalletItems = [];
let selectedMobileWallet = null;
let mobileLaunchPending = false;
let mobileLaunchTimeout = null;
let mobileLaunchAttempt = 0;
let walletListRequestId = 0;
let walletSearchTimeout = null;
let activeNamespace = "";
let activeNetworkName = "";
let dashboardRequestId = 0;
const verifyingTasks = new Set();
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");
const projectId = (import.meta.env.VITE_REOWN_PROJECT_ID || "").trim();
let parsedApiUrl = null;
try {
  if (apiBaseUrl) parsedApiUrl = new URL(apiBaseUrl, window.location.origin);
} catch {
  // Invalid API configuration is reported in the dashboard instead of breaking startup.
}
const apiIsSecure = parsedApiUrl && (
  (parsedApiUrl.protocol === "https:" ||
    (parsedApiUrl.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(parsedApiUrl.hostname))) &&
  !parsedApiUrl.username && !parsedApiUrl.password &&
  parsedApiUrl.pathname === "/" && !parsedApiUrl.search && !parsedApiUrl.hash
);
const apiConfigurationError = apiBaseUrl && (!parsedApiUrl || !apiIsSecure)
  ? "Set VITE_API_BASE_URL to an HTTPS API origin without credentials (HTTP is allowed only on localhost)."
  : "";
const evmNetworkNames = {
  1: "Ethereum",
  56: "BNB Smart Chain",
  137: "Polygon",
  42161: "Arbitrum",
  10: "Optimism",
  43114: "Avalanche",
  8453: "Base",
};

const $ = (id) => document.getElementById(id);
const modal = $("walletModalBackdrop");
const walletOptions = $("walletOptions");
const wallets = [
  { id: "walletConnect", name: "WalletConnect", short: "W" },
  { id: "metamask", name: "MetaMask", short: "M" },
  { id: "trust", name: "Trust Wallet", short: "T" },
  { id: "coinbase", name: "Coinbase Wallet", short: "C" },
  { id: "phantom", name: "Phantom", short: "P" },
  { id: "rainbow", name: "Rainbow", short: "R" },
  { id: "binance", name: "Binance Wallet", short: "B" },
  { id: "okx", name: "OKX Wallet", short: "O" },
];

function formatAddress(address) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 4200);
}

function setStatus(address, state = "connected") {
  $("navConnectBtn").hidden = true;
  $("headerWallet").hidden = false;
  $("headerAddress").textContent = formatAddress(address);
  $("headerWallet").dataset.address = address;
  $("headerWallet").setAttribute("aria-label", `Connected wallet ${formatAddress(address)}. Activate to disconnect.`);
  const network = activeNetworkName ? ` on ${activeNetworkName}` : "";
  $("connectionStatus").textContent = state === "connected"
    ? `Connected: ${formatAddress(address)}${network}`
    : state;
}

function openModal() {
  if (connectionPending) return;
  previousFocus = document.activeElement;
  modal.hidden = false;
  $("walletSearch").value = "";
  renderWalletRows("");
  $("walletModalStatus").textContent = "Preparing secure wallet connections with Reown…";
  selectedMobileWallet = null;
  if (!isWalletConnectUriUsable()) walletConnectReady = false;
  updateWalletLaunchActions();
  void initializeWalletKit().then(async () => {
    walletKitReady = true;
    renderWalletRows($("walletSearch").value);
    if (coreHelperUtil?.isMobile()) {
      await prepareMobileWallets();
    } else {
      await waitForWalletButton();
      if (!modal.hidden) $("walletModalStatus").textContent = "Choose a wallet to connect securely with Reown.";
    }
  }).catch((error) => {
    walletKitReady = false;
    const message = error?.message || "Wallet connections could not be prepared. Check your network and try again.";
    $("walletModalStatus").textContent = message;
    renderWalletRows($("walletSearch").value);
    showToast(message);
  });
  setTimeout(() => $("sheetClose").focus(), 0);
}

function closeModal() {
  if (connectionPending && appKit?.isOpen()) {
    appKit.close().catch((error) => showToast(error?.message || "Wallet connection could not be cancelled."));
  }
  if (!provider && coreHelperUtil?.isMobile()) {
    appKit?.resetWalletConnectUri();
    appKit?.resetConnectingWallet();
    walletPreparationPromise = null;
    walletConnectReady = false;
  }
  clearMobileLaunch();
  selectedMobileWallet = null;
  updateWalletLaunchActions();
  hideWalletPicker();
}

function hideWalletPicker() {
  modal.hidden = true;
  if (previousFocus?.focus) previousFocus.focus();
}

function renderWalletRows(query = "") {
  walletOptions.replaceChildren();
  const normalized = query.trim().toLowerCase();
  const choices = coreHelperUtil?.isMobile() && mobileWalletItems.length
    ? mobileWalletItems.map((walletItem) => ({
      id: walletItem.id,
      name: walletItem.name,
      short: walletItem.name.trim().charAt(0).toUpperCase() || "W",
      walletItem,
    }))
    : wallets;
  choices.filter((wallet) => wallet.name.toLowerCase().includes(normalized)).forEach((wallet) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "wallet-row";
    button.dataset.wallet = wallet.id;
    button.disabled = (!window.ethereum && !walletKitReady) ||
      (!window.ethereum && coreHelperUtil?.isMobile() && !walletConnectReady) ||
      connectionPending;
    const logo = document.createElement("span");
    logo.className = "wallet-row__logo";
    logo.setAttribute("aria-hidden", "true");
    logo.textContent = wallet.short;
    const name = document.createElement("span");
    name.className = "wallet-row__name";
    name.textContent = wallet.name;
    const arrow = document.createElement("span");
    arrow.className = "wallet-row__arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "→";
    button.append(logo, name, arrow);
    button.addEventListener("click", () => connectWallet(wallet));
    walletOptions.append(button);
  });
  if (!walletOptions.childElementCount) {
    const empty = document.createElement("p");
    empty.className = "modal-status";
    empty.textContent = "No wallet matches that name.";
    walletOptions.append(empty);
  }
}

function withTimeout(promise, timeoutMs, message) {
  let timeout;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timeout));
}

function isWalletConnectUriUsable(snapshot = appKit?.getWalletConnectUri()) {
  return Boolean(snapshot?.wcUri?.startsWith("wc:") && !snapshot.wcError &&
    (!snapshot.wcPairingExpiry || snapshot.wcPairingExpiry > Date.now()));
}

function waitForWalletConnectUri(timeoutMs) {
  return new Promise((resolve, reject) => {
    let timeout;
    let settled = false;
    let unsubscribe = () => {};
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      unsubscribe();
      callback(value);
    };
    const checkUriState = () => {
      const snapshot = appKit.getWalletConnectUri();
      if (isWalletConnectUriUsable(snapshot)) {
        finish(resolve, snapshot);
      } else if (snapshot.wcError) {
        finish(reject, new Error("Reown could not prepare a wallet connection link. Check your network and try again."));
      }
    };

    unsubscribe = appKit.subscribeWalletConnectUri(checkUriState);
    timeout = setTimeout(() => {
      finish(reject, new Error("Wallet connection setup timed out. Retry or use Copy Link after setup completes."));
    }, timeoutMs);

    void appKit.prefetchWalletConnectUri().then(checkUriState).catch((error) => {
      if (!isWalletConnectUriUsable()) finish(reject, error);
    });
    checkUriState();
  });
}

function supportsEvmWallet(wallet) {
  const namespaces = wallet.walletInfo?.supportedNamespaces || [];
  if (namespaces.length) return namespaces.includes("eip155");
  const chains = wallet.walletInfo?.supportedChains || [];
  return !chains.length || chains.some((chain) => String(chain).startsWith("eip155:"));
}

function updateWalletLaunchActions() {
  const openButton = $("walletOpen");
  const copyButton = $("walletCopyLink");
  if (!openButton || !copyButton) return;
  const snapshot = appKit?.getWalletConnectUri();
  const uriAvailable = walletConnectReady && isWalletConnectUriUsable(snapshot);
  openButton.hidden = !selectedMobileWallet;
  openButton.disabled = !selectedMobileWallet?.walletInfo?.deepLink ||
    !uriAvailable || connectionPending || mobileLaunchPending;
  copyButton.hidden = !uriAvailable;
  copyButton.disabled = connectionPending;
  $("walletOpenLabel").textContent = selectedMobileWallet
    ? `Open ${selectedMobileWallet.name}`
    : "Open wallet";
}

function clearMobileLaunch() {
  clearTimeout(mobileLaunchTimeout);
  mobileLaunchTimeout = null;
  mobileLaunchAttempt += 1;
  mobileLaunchPending = false;
  appKit?.resetConnectingWallet();
  updateWalletLaunchActions();
}

async function prepareMobileWallets({ refresh = false } = {}) {
  if (!coreHelperUtil?.isMobile() || !appKit) return;
  if (refresh || (walletPreparationPromise && !isWalletConnectUriUsable())) {
    walletPreparationPromise = null;
    walletConnectReady = false;
  }
  if (!walletPreparationPromise) {
    walletConnectReady = false;
    walletPreparationPromise = (async () => {
      await withTimeout(
        appKit.fetchWallets({ entries: 100 }),
        15000,
        "Wallet options timed out while loading. Check your network and try again.",
      );
      mobileWalletItems = appKit.getWalletList().wcWallets.filter(supportsEvmWallet);
      renderWalletRows($("walletSearch").value);
      await waitForWalletConnectUri(20000);
      if (!isWalletConnectUriUsable()) {
        throw new Error("Reown could not prepare a wallet connection link. Check your network and try again.");
      }
      walletConnectReady = true;
      renderWalletRows($("walletSearch").value);
      updateWalletLaunchActions();
      if (!modal.hidden) {
        $("walletModalStatus").textContent = selectedMobileWallet
          ? `${selectedMobileWallet.name} is ready. Tap Open to continue in the wallet app.`
          : "Choose a wallet to connect securely with Reown.";
      }
    })().catch((error) => {
      walletPreparationPromise = null;
      walletConnectReady = false;
      appKit?.resetWalletConnectUri();
      renderWalletRows($("walletSearch").value);
      updateWalletLaunchActions();
      throw error;
    });
  }
  return walletPreparationPromise;
}

async function searchMobileWallets(query) {
  const requestId = ++walletListRequestId;
  clearTimeout(walletSearchTimeout);
  walletSearchTimeout = setTimeout(async () => {
    try {
      await withTimeout(
        appKit.fetchWallets({ search: query.trim(), entries: 100 }),
        15000,
        "Wallet search timed out. Check your network and try again.",
      );
      if (requestId !== walletListRequestId) return;
      mobileWalletItems = appKit.getWalletList().wcWallets.filter(supportsEvmWallet);
      renderWalletRows($("walletSearch").value);
    } catch (error) {
      if (requestId === walletListRequestId) {
        $("walletModalStatus").textContent = error?.message || "Wallet search failed. Try again.";
      }
    }
  }, 250);
}

async function copyWalletConnectUri() {
  const uri = appKit?.getWalletConnectUri().wcUri;
  if (!uri || !isWalletConnectUriUsable()) {
    showToast("The wallet connection link is not ready. Retry wallet setup.");
    return;
  }
  try {
    await navigator.clipboard.writeText(uri);
    showToast("Wallet connection link copied");
  } catch {
    try {
      const input = document.createElement("textarea");
      input.value = uri;
      input.setAttribute("readonly", "");
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.append(input);
      input.select();
      const copied = document.execCommand("copy");
      input.remove();
      if (!copied) throw new Error("Clipboard copy was refused.");
      showToast("Wallet connection link copied");
    } catch {
      showToast("Could not copy the wallet connection link. Check clipboard permissions and try again.");
    }
  }
}

function launchSelectedMobileWallet() {
  const wallet = selectedMobileWallet;
  if (!wallet || connectionPending) return;
  if (!isWalletConnectUriUsable()) {
    walletConnectReady = false;
    updateWalletLaunchActions();
    $("walletModalStatus").textContent = "The connection link expired. Preparing a fresh link…";
    void prepareMobileWallets({ refresh: true }).catch((error) => {
      $("walletModalStatus").textContent = error?.message || "A fresh wallet link could not be prepared.";
      showToast($("walletModalStatus").textContent);
    });
    return;
  }
  if (!wallet.walletInfo?.deepLink) {
    $("walletModalStatus").textContent = `Reown has no mobile launch link for ${wallet.name}. Copy the connection link or choose another wallet.`;
    return;
  }
  connectionPending = true;
  updateWalletLaunchActions();
  $("walletModalStatus").textContent = `Opening ${wallet.name}. Approve the connection in the wallet, then return to this browser.`;
  try {
    const launch = appKit.connectWallet(wallet, "eip155");
    mobileLaunchPending = true;
    const attempt = ++mobileLaunchAttempt;
    mobileLaunchTimeout = setTimeout(() => {
      if (attempt !== mobileLaunchAttempt) return;
      mobileLaunchPending = false;
      mobileLaunchTimeout = null;
      appKit?.resetConnectingWallet();
      updateWalletLaunchActions();
      if (!provider && !modal.hidden) {
        $("walletModalStatus").textContent = `No connection was received from ${wallet.name}. Retry Open or use Copy Link.`;
      }
    }, 60000);
    void launch.then(() => {
      if (!provider && !modal.hidden) {
        $("walletModalStatus").textContent = `If ${wallet.name} did not open, use Copy Link. After approving, return here to continue.`;
      }
    }).catch((error) => {
      const message = connectionFailureMessage(error, wallet);
      $("walletModalStatus").textContent = message;
      showToast(message);
    }).finally(() => {
      if (attempt !== mobileLaunchAttempt) return;
      clearTimeout(mobileLaunchTimeout);
      mobileLaunchTimeout = null;
      mobileLaunchPending = false;
      appKit?.resetConnectingWallet();
      updateWalletLaunchActions();
    });
  } catch (error) {
    const message = connectionFailureMessage(error, wallet);
    $("walletModalStatus").textContent = message;
    showToast(message);
  } finally {
    connectionPending = false;
    updateWalletLaunchActions();
  }
}

function waitForWalletButton() {
  if (walletButton?.isReady()) return Promise.resolve();
  if (!walletButtonReadyPromise) {
    walletButtonReadyPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        walletButtonReadyPromise = null;
        reject(new Error("Reown wallet options timed out while loading. Check your network and try again."));
      }, 15000);
      const settle = (isReady) => {
        clearTimeout(timeout);
        if (isReady) resolve();
        else {
          walletButtonReadyPromise = null;
          reject(new Error("Reown could not load wallet options. Check your network and try again."));
        }
      };
      walletButton?.subscribeIsReady(({ isReady }) => settle(isReady));
    });
  }
  return walletButtonReadyPromise;
}

async function initializeWalletKit() {
  if (!/^[\da-f]{32}$/i.test(projectId)) {
    throw new Error("Wallet connections need a valid VITE_REOWN_PROJECT_ID. Set it in the build environment and rebuild.");
  }
  if (!walletKitPromise) {
    walletKitPromise = Promise.all([
      import("@reown/appkit"),
      import("@reown/appkit-adapter-ethers"),
      import("@reown/appkit-adapter-solana"),
      import("@reown/appkit-wallet-button"),
      import("@reown/appkit/networks"),
    ]).then(async ([appKitModule, adapterModule, solanaAdapterModule, walletButtonModule, networks]) => {
      appKit = appKitModule.createAppKit({
        adapters: [
          new adapterModule.EthersAdapter(),
          new solanaAdapterModule.SolanaAdapter(),
        ],
        networks: [
          networks.mainnet,
          networks.optimism,
          networks.polygon,
          networks.base,
          networks.arbitrum,
          networks.bsc,
          networks.avalanche,
          networks.solana,
          networks.solanaDevnet,
          networks.solanaTestnet,
        ],
        projectId,
        themeMode: "dark",
        themeVariables: {
          "--w3m-accent": "#8d36ff",
          "--w3m-font-family": "DM Sans, sans-serif",
          "--w3m-border-radius-master": "12px",
        },
        metadata: {
          name: "Basin Season 2",
          description: "Message-only wallet ownership verification.",
          url: window.location.origin,
          icons: [],
        },
        enableCoinbase: true,
        experimental_preferUniversalLinks: true,
        features: {
          analytics: false,
          email: false,
          socials: [],
          swaps: false,
          onramp: false,
        },
      });
      coreHelperUtil = appKitModule.CoreHelperUtil;
      await withTimeout(
        appKit.ready(),
        15000,
        "Reown wallet initialization timed out. Check your network and try again.",
      );
      walletButton = walletButtonModule.createAppKitWalletButton({ namespace: "eip155" });
      appKit.subscribeAccount(handleEvmAccount, "eip155");
      refreshConnectedAccount();
      appKit.subscribeAccount(({ address, isConnected }) => {
        if (!isConnected && provider && activeNamespace === "solana") {
          clearConnection();
          showToast("Solana wallet disconnected");
        } else if (isConnected && address && !provider) {
          const walletProvider = appKit.getWalletProvider("solana");
          if (!walletProvider) return;
          provider = walletProvider;
          activeNamespace = "solana";
          activeNetworkName = "Solana";
          sessionToken = "";
          hideWalletPicker();
          setStatus(address);
          showAuth(address);
          showToast(`Connected ${formatAddress(address)} on Solana.`);
        } else if (isConnected && address && provider && activeNamespace === "solana" &&
                   selectedAddress && address !== selectedAddress) {
          sessionToken = "";
          selectedAddress = address;
          setStatus(address, `Solana wallet account changed to ${formatAddress(address)}.`);
          showAuth(address);
          showToast("Solana account changed.");
        }
      }, "solana");
      appKit.subscribeNetwork(({ chainId, caipNetwork }) => {
        if (!provider) return;
        const networkId = typeof chainId === "string"
          ? Number.parseInt(chainId, chainId.startsWith("0x") ? 16 : 10)
          : Number(chainId);
        activeNetworkName = caipNetwork?.name ||
          evmNetworkNames[networkId] ||
          (String(caipNetwork?.caipNetworkId || "").startsWith("solana:")
            ? "Solana"
            : "");
        if (activeNetworkName) {
          showToast(`Network: ${activeNetworkName}`);
        }
      });
      return { appKit };
    }).catch((error) => {
      walletKitPromise = null;
      appKit = null;
      coreHelperUtil = null;
      walletButton = null;
      walletKitReady = false;
      walletButtonReadyPromise = null;
      throw error;
    });
  }
  return walletKitPromise;
}

function buildMessage(address, nonce = "") {
  const lines = [
    "Basin Season 2 wallet ownership verification",
    `Address: ${address}`,
    ...(nonce ? [`Nonce: ${nonce}`] : []),
    "Purpose: Prove control of this wallet.",
    "This signature is message-only and does not authorize any transaction, transfer, token approval, or contract permission.",
  ];
  return lines.join("\n");
}

function showAuth(address) {
  selectedAddress = address;
  const connectedAddress = $("headerWallet").dataset.address || "";
  const matchingWallet = Boolean(provider && (
    activeNamespace === "solana"
      ? connectedAddress === address
      : connectedAddress.toLowerCase() === address.toLowerCase()
  ));
  $("initialScreen").hidden = true;
  $("resultScreen").hidden = true;
  $("authScreen").hidden = false;
  $("authAddressPreview").textContent = address;
  $("authMessagePreview").textContent = buildMessage(address);
  $("authStatusChip").innerHTML = "<span></span><b>Pending</b>";
  if (activeNamespace === "solana") {
    $("authStatus").textContent = matchingWallet
      ? "Solana wallet connected. Message signing is not enabled for Solana."
      : "Connect the Solana wallet that controls this address.";
  } else {
    $("authStatus").textContent = matchingWallet
      ? "Review the message, then choose Sign message to verify this address."
      : "Connect the wallet that controls this address to sign the message.";
  }
  $("signBtn").disabled = activeNamespace === "solana" || !matchingWallet;
  $("authConnectBtn").hidden = matchingWallet;
  setTimeout(() => $("authTitle").focus(), 0);
}

function isRejected(error) {
  return error?.code === 4001 || /reject|denied/i.test(error?.message || "");
}

function isCancelled(error) {
  return /cancel|modal closed/i.test(error?.message || "");
}

function connectionFailureMessage(error, wallet) {
  if (isRejected(error)) return "Connection was rejected. No wallet was connected.";
  if (isCancelled(error)) return "Connection was cancelled. No wallet was connected.";
  const code = error?.code ?? error?.data?.originalError?.code;
  if (code === 4901 || code === 4902 || /unsupported chain|chain not supported/i.test(error?.message || "")) {
    return "This wallet is on an unsupported network. Switch to a supported network and try again.";
  }
  if (/timeout|timed out/i.test(error?.message || "")) {
    return `The ${wallet.name} connection timed out. Check the wallet and try again.`;
  }
  if (/network|fetch|websocket|connection refused/i.test(error?.message || "")) {
    return "The wallet connection service could not be reached. Check your network and try again.";
  }
  return error?.shortMessage || error?.message || `Could not start a ${wallet.name} connection. Check that the wallet is available and try again.`;
}

function handleEvmAccount({ address, isConnected }) {
  if (!isConnected && provider && activeNamespace === "eip155") {
    clearConnection();
    showToast("Wallet disconnected");
  } else if (isConnected && address && !provider) {
    const walletProvider = appKit.getWalletProvider("eip155");
    if (!walletProvider) return;
    clearMobileLaunch();
    provider = walletProvider;
    activeNamespace = "eip155";
    const chainId = appKit.getChainId();
    const numericChainId = typeof chainId === "string"
      ? Number.parseInt(chainId, chainId.startsWith("0x") ? 16 : 10)
      : Number(chainId);
    activeNetworkName = evmNetworkNames[numericChainId] || "";
    sessionToken = "";
    appKit.resetWalletConnectUri();
    walletPreparationPromise = null;
    walletConnectReady = false;
    selectedMobileWallet = null;
    updateWalletLaunchActions();
    hideWalletPicker();
    setStatus(address);
    showAuth(address);
    showToast(`Connected ${formatAddress(address)}${activeNetworkName ? ` on ${activeNetworkName}` : ""}.`);
  } else if (isConnected && address && provider && selectedAddress &&
             address.toLowerCase() !== selectedAddress.toLowerCase()) {
    sessionToken = "";
    dashboardRequestId += 1;
    showApiUnavailable("Account changed. Verify the new wallet to load its rewards.");
    selectedAddress = address;
    setStatus(address, `Wallet account changed to ${formatAddress(address)}. Verify ownership again.`);
    showAuth(address);
    showToast("Account changed. Verify the new wallet to continue.");
  }
}

function refreshConnectedAccount() {
  const account = appKit?.getAccount("eip155");
  if (account) handleEvmAccount(account);
  if (mobileLaunchPending && document.visibilityState === "visible" && !account?.isConnected) {
    clearMobileLaunch();
    if (!modal.hidden) {
      $("walletModalStatus").textContent = "No connection was completed. Retry Open or use Copy Link.";
    }
  }
}

async function connectWallet(wallet) {
  if (connectionPending) return;

  // On mobile, use the Reown mobile wallet flow (deep links / WalletConnect URI)
  // This handles Trust Wallet, MetaMask mobile, and other WalletConnect wallets properly
  if (coreHelperUtil?.isMobile()) {
    // Find the corresponding mobile wallet item from Reown's wallet list
    selectedMobileWallet = wallet.walletItem || mobileWalletItems.find((item) =>
      item.name.toLowerCase() === wallet.name.toLowerCase()
    ) || null;

    if (!selectedMobileWallet) {
      $("walletModalStatus").textContent = `Reown did not return mobile connection details for ${wallet.name}. Search for another wallet or retry.`;
      return;
    }

    if (!selectedMobileWallet.walletInfo?.deepLink) {
      $("walletModalStatus").textContent = `Reown has no mobile launch link for ${wallet.name}. Copy the connection link or choose another wallet.`;
      return;
    }

    // Ensure WalletConnect URI is ready
    if (!isWalletConnectUriUsable()) {
      $("walletModalStatus").textContent = `Preparing a secure connection link for ${wallet.name}…`;
      try {
        await prepareMobileWallets();
        $("walletModalStatus").textContent = isWalletConnectUriUsable()
          ? `${wallet.name} is ready. Tap Open to continue in the wallet app.`
          : "The wallet connection link is not ready. Retry setup or try another wallet.";
      } catch (error) {
        $("walletModalStatus").textContent = error?.message || "Wallet connection setup failed. Retry or choose another wallet.";
        showToast($("walletModalStatus").textContent);
      }
      return;
    }

    // WalletConnect URI is ready - show the Open button
    $("walletModalStatus").textContent = `${wallet.name} is ready. Tap Open to continue in the wallet app.`;
    updateWalletLaunchActions();
    return;
  }

  // Desktop: try injected provider first (MetaMask, Coinbase Wallet extension, etc.)
  if (window.ethereum) {
    connectionPending = true;
    const row = [...walletOptions.querySelectorAll(".wallet-row")].find((item) => item.dataset.wallet === wallet.id);
    if (row) row.disabled = true;
    $("walletModalStatus").textContent = `Connecting to ${wallet.name}. Approve the request in your wallet.`;
    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      const address = Array.isArray(accounts) ? accounts[0] : "";
      if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
        throw new Error("The wallet did not return a valid account.");
      }
      provider = window.ethereum;
      activeNamespace = "eip155";
      activeNetworkName = "";
      sessionToken = "";
      hideWalletPicker();
      setStatus(address);
      showAuth(address);
      showToast(`Connected ${formatAddress(address)}.`);
    } catch (error) {
      const message = connectionFailureMessage(error, wallet);
      $("walletModalStatus").textContent = message;
      showToast(message);
    } finally {
      connectionPending = false;
      if (row) row.disabled = false;
    }
    return;
  }

  // Desktop fallback: use Reown wallet button for WalletConnect wallets
  connectionPending = true;
  const row = [...walletOptions.querySelectorAll(".wallet-row")].find((item) => item.dataset.wallet === wallet.id);
  if (row) row.disabled = true;
  $("walletModalStatus").textContent = `Connecting to ${wallet.name} securely with Reown.`;

  try {
    await initializeWalletKit();
    await waitForWalletButton();
    hideWalletPicker();
    await withTimeout(
      walletButton.connect(wallet.id),
      60000,
      `The ${wallet.name} connection timed out. Check the wallet and try again.`,
    );
  } catch (error) {
    const message = connectionFailureMessage(error, wallet);
    $("walletModalStatus").textContent = message;
    showToast(message);
  } finally {
    connectionPending = false;
    if (row) row.disabled = false;
  }
}

function apiUrl(path) {
  if (!apiBaseUrl || apiConfigurationError) {
    throw new Error(apiConfigurationError || "The Basin rewards API is not configured.");
  }
  return `${apiBaseUrl}${path}`;
}

async function apiRequest(path, { method = "GET", body } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  const headers = { Accept: "application/json" };
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  try {
    const response = await fetch(apiUrl(path), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit",
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error || `Basin service returned HTTP ${response.status}.`);
    }
    if (!data || typeof data !== "object") {
      throw new Error("Basin service returned an invalid response.");
    }
    return data;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("The Basin service took too long to respond.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function showApiUnavailable(message = "Live Basin rewards data is unavailable.") {
  $("rewardsStatus").textContent = message;
  $("pointsValue").textContent = "—";
  $("pointsNote").textContent = "No verified data";
  $("tasksProgress").textContent = "—";
  $("taskProgressBar").value = 0;
  $("eligibilityValue").textContent = "Not checked";
  $("taskList").replaceChildren();
  $("taskList").append(makeEmptyState(message));
  $("rewardList").replaceChildren();
  $("rewardList").append(makeEmptyState("Reward details will appear when the Basin service publishes them."));
}

function makeEmptyState(message) {
  const paragraph = document.createElement("p");
  paragraph.className = "empty-state";
  paragraph.textContent = message;
  return paragraph;
}

function requireNumber(value, label, { integer = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || (integer && !Number.isInteger(value))) {
    throw new Error(`Basin returned an invalid ${label}.`);
  }
  return value;
}

function validateTasks(data) {
  if (!Array.isArray(data.tasks) || data.tasks.length > 100) throw new Error("Basin returned an invalid task list.");
  const taskIds = new Set();
  return data.tasks.map((task) => {
    if (!task || typeof task.id !== "string" || !task.id || task.id.length > 160 ||
        typeof task.title !== "string" || typeof task.description !== "string" ||
        !["available", "completed"].includes(task.status) || taskIds.has(task.id)) {
      throw new Error("Basin returned an invalid task.");
    }
    taskIds.add(task.id);
    return {
      id: task.id,
      title: task.title.slice(0, 160),
      description: task.description.slice(0, 1000),
      rewardPoints: requireNumber(task.rewardPoints, "task reward"),
      status: task.status,
    };
  });
}

function renderTasks(tasks) {
  const list = $("taskList");
  list.replaceChildren();
  if (!tasks.length) {
    list.append(makeEmptyState("There are no tasks available for this wallet."));
    return;
  }

  for (const task of tasks) {
    const row = document.createElement("article");
    row.className = "task-row";
    const details = document.createElement("div");
    const title = document.createElement("h4");
    title.textContent = task.title;
    const description = document.createElement("p");
    description.textContent = task.description;
    const meta = document.createElement("div");
    meta.className = "task-row__meta";
    const reward = document.createElement("span");
    reward.className = "task-reward";
    reward.textContent = `${new Intl.NumberFormat().format(task.rewardPoints)} points`;
    const status = document.createElement("span");
    status.className = "task-status";
    status.dataset.status = task.status;
    status.textContent = task.status === "completed" ? "Verified complete" : "Available";
    meta.append(reward, status);
    details.append(title, description, meta);

    const action = document.createElement("button");
    action.type = "button";
    action.className = "task-action";
    action.dataset.taskId = task.id;
    if (task.status === "completed") {
      action.textContent = "Completed";
      action.disabled = true;
    } else if (!provider) {
      action.textContent = "Connect wallet";
      action.addEventListener("click", openModal);
    } else if (!sessionToken) {
      action.textContent = "Verify wallet";
      action.addEventListener("click", () => {
        if (provider) {
          showAuth($("headerWallet").dataset.address);
          return;
        }
        $("authTitle").scrollIntoView({ behavior: "smooth", block: "center" });
        $("authTitle").focus({ preventScroll: true });
      });
    } else {
      action.textContent = "Verify completion";
      action.addEventListener("click", () => verifyTask(task, action));
    }
    row.append(details, action);
    list.append(row);
  }
}

function renderRewards(rewards) {
  const list = $("rewardList");
  list.replaceChildren();
  if (!Array.isArray(rewards) || rewards.length > 100) throw new Error("Basin returned an invalid reward list.");
  if (!rewards.length) {
    list.append(makeEmptyState("No rewards have been published for this wallet."));
    return;
  }
  rewards.forEach((reward) => {
    if (!reward || typeof reward.name !== "string" || typeof reward.description !== "string") {
      throw new Error("Basin returned an invalid reward.");
    }
    const row = document.createElement("article");
    row.className = "reward-row";
    const detail = document.createElement("div");
    const name = document.createElement("h4");
    name.textContent = reward.name.slice(0, 160);
    const description = document.createElement("p");
    description.textContent = reward.description.slice(0, 1000);
    detail.append(name, description);
    const value = document.createElement("span");
    value.className = "reward-value";
    value.textContent = typeof reward.value === "string" ? reward.value.slice(0, 100) : "Details unavailable";
    row.append(detail, value);
    list.append(row);
  });
}

async function loadDashboard(address) {
  if (!apiBaseUrl || apiConfigurationError) {
    showApiUnavailable(apiConfigurationError || "Rewards and tasks need a Basin backend; no data is being simulated.");
    return;
  }
  if (!sessionToken) {
    showApiUnavailable("Verify wallet ownership with the Basin service to access your private rewards data.");
    return;
  }

  const requestId = ++dashboardRequestId;
  $("rewardsStatus").textContent = "Loading verified rewards and tasks…";
  $("pointsValue").textContent = "…";
  $("tasksProgress").textContent = "…";
  $("eligibilityValue").textContent = "Checking";
  $("taskList").replaceChildren(makeEmptyState("Loading tasks…"));
  $("rewardList").replaceChildren(makeEmptyState("Loading rewards…"));

  const encodedAddress = encodeURIComponent(address);
  const results = await Promise.allSettled([
    apiRequest(`/api/rewards?address=${encodedAddress}`),
    apiRequest(`/api/tasks?address=${encodedAddress}`),
  ]);
  if (requestId !== dashboardRequestId || address !== selectedAddress) return;

  const [rewardsResult, tasksResult] = results;
  if (rewardsResult.status === "fulfilled") {
    try {
      const rewards = rewardsResult.value;
      const points = requireNumber(rewards.points, "points");
      const completed = requireNumber(rewards.completedTasks, "completed task count", { integer: true });
      const total = requireNumber(rewards.totalTasks, "task count", { integer: true });
      if (completed > total || ![true, false, null].includes(rewards.eligibility)) {
        throw new Error("Basin returned inconsistent rewards data.");
      }
      $("pointsValue").textContent = new Intl.NumberFormat().format(points);
      $("pointsNote").textContent = "Current verified balance";
      $("tasksProgress").textContent = `${completed} / ${total}`;
      $("taskProgressBar").value = total ? completed / total : 0;
      const eligibilityText = rewards.eligibility === null
        ? "Pending"
        : rewards.eligibility ? "Eligible" : "Not eligible";
      $("eligibilityValue").textContent = eligibilityText;
      $("rewardsStatus").textContent = "Rewards data confirmed by Basin.";
      renderRewards(rewards.availableRewards);
    } catch (error) {
      $("pointsValue").textContent = "—";
      $("tasksProgress").textContent = "—";
      $("taskProgressBar").value = 0;
      $("eligibilityValue").textContent = "Unavailable";
      $("rewardList").replaceChildren(makeEmptyState(error.message));
      $("rewardsStatus").textContent = error.message;
    }
  } else {
    $("pointsValue").textContent = "—";
    $("pointsNote").textContent = "No verified data";
    $("tasksProgress").textContent = "—";
    $("taskProgressBar").value = 0;
    $("eligibilityValue").textContent = "Unavailable";
    $("rewardList").replaceChildren(makeEmptyState(rewardsResult.reason.message));
    $("rewardsStatus").textContent = rewardsResult.reason.message;
  }

  if (tasksResult.status === "fulfilled") {
    try {
      renderTasks(validateTasks(tasksResult.value));
    } catch (error) {
      $("taskList").replaceChildren(makeEmptyState(error.message));
    }
  } else {
    $("taskList").replaceChildren(makeEmptyState(tasksResult.reason.message));
  }
}

async function verifyTask(task, button) {
  if (verifyingTasks.has(task.id) || !sessionToken || !selectedAddress) return;
  verifyingTasks.add(task.id);
  button.disabled = true;
  button.textContent = "Checking…";
  try {
    const result = await apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/verify`, { method: "POST", body: {} });
    if (result.status !== "completed") {
      throw new Error("Basin has not confirmed this task yet.");
    }
    showToast("Task completion confirmed by Basin");
    await loadDashboard(selectedAddress);
  } catch (error) {
    showToast(error.message || "Task verification failed");
    button.disabled = false;
    button.textContent = "Verify completion";
  } finally {
    verifyingTasks.delete(task.id);
  }
}

async function loadLeaderboard() {
  if (!apiBaseUrl || apiConfigurationError) {
    $("leaderboardStatus").textContent = apiConfigurationError || "Leaderboard data is unavailable until the Basin backend is configured.";
    $("leaderboardList").replaceChildren(makeEmptyState("No live leaderboard data is available."));
    return;
  }
  $("leaderboardStatus").textContent = "Loading current rankings…";
  try {
    const data = await apiRequest("/api/leaderboard");
    if (!Array.isArray(data.entries) || data.entries.length > 100) throw new Error("Basin returned an invalid leaderboard.");
    const list = $("leaderboardList");
    list.replaceChildren();
    if (!data.entries.length) list.append(makeEmptyState("There are no published rankings yet."));
    data.entries.forEach((entry) => {
      if (!entry || !Number.isInteger(entry.rank) || entry.rank < 1 ||
          typeof entry.participant !== "string" || !entry.participant) {
        throw new Error("Basin returned an invalid leaderboard entry.");
      }
      const row = document.createElement("div");
      row.className = "leaderboard-row";
      const rank = document.createElement("span");
      rank.className = "leaderboard-rank";
      rank.textContent = `#${entry.rank}`;
      const participant = document.createElement("span");
      participant.className = "leaderboard-participant";
      participant.textContent = entry.participant.slice(0, 100);
      const points = document.createElement("span");
      points.className = "leaderboard-points";
      points.textContent = `${new Intl.NumberFormat().format(requireNumber(entry.points, "leaderboard points"))} pts`;
      row.append(rank, participant, points);
      list.append(row);
    });
    $("leaderboardStatus").textContent = "Rankings provided by the Basin rewards service.";
  } catch (error) {
    $("leaderboardStatus").textContent = error.message || "Leaderboard data could not be loaded.";
    $("leaderboardList").replaceChildren(makeEmptyState($("leaderboardStatus").textContent));
  }
}

async function signMessage() {
  if (!provider || activeNamespace === "solana" || !selectedAddress || $("signBtn").disabled) return;
  $("signBtn").disabled = true;
  $("signBtn").querySelector("span").textContent = "Waiting for wallet…";
  $("authStatusChip").innerHTML = "<span></span><b>Signing</b>";
  $("authStatus").textContent = "Approve only the readable message shown above in your wallet.";

  try {
    const accounts = await provider.request({ method: "eth_accounts" });
    const account = Array.isArray(accounts) ? accounts[0] : null;
    if (!account || !/^0x[0-9a-fA-F]{40}$/.test(account)) throw new Error("The wallet is disconnected.");
    if (account.toLowerCase() !== selectedAddress.toLowerCase()) {
      throw new Error("The connected account changed. Reconnect the matching address.");
    }

    let nonce = "";
    if (apiBaseUrl && !apiConfigurationError) {
      const challenge = await apiRequest(`/api/auth/challenge?address=${encodeURIComponent(account)}`);
      if (typeof challenge.nonce !== "string" || !/^[A-Za-z0-9._~-]{1,256}$/.test(challenge.nonce)) {
        throw new Error("Basin returned an invalid signature challenge.");
      }
      nonce = challenge.nonce;
    }
    const message = buildMessage(account, nonce);
    $("authMessagePreview").textContent = message;
    const signature = await provider.request({ method: "personal_sign", params: [message, account] });
    if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature)) {
      throw new Error("The wallet returned an invalid signature.");
    }
    const { recoverMessageAddress } = await import("viem");
    const recovered = await recoverMessageAddress({ message, signature });
    if (recovered.toLowerCase() !== account.toLowerCase()) {
      throw new Error("Signature verification failed. The signature does not match this address.");
    }

    sessionToken = "";
    if (nonce) {
      const session = await apiRequest("/api/auth/verify", {
        method: "POST",
        body: { address: account, nonce, message, signature },
      });
      if (typeof session.accessToken !== "string" || !session.accessToken || session.accessToken.length > 8192) {
        throw new Error("Basin did not return a valid rewards session.");
      }
      sessionToken = session.accessToken;
    }

    $("authStatusChip").innerHTML = "<span></span><b>Verified</b>";
    $("authStatus").textContent = nonce
      ? "Ownership signature was verified locally and by Basin."
      : "Ownership signature verified on this device. Rewards eligibility is not confirmed.";
    $("verificationDescription").textContent = nonce
      ? "Basin verified the wallet challenge. This proves address control only; it does not confirm reward eligibility."
      : "The signature was recovered and matches this address. It proves wallet ownership only, not rewards eligibility.";
    $("authScreen").hidden = true;
    $("resultAddress").textContent = account;
    $("resultScreen").hidden = false;
    setStatus(account);
    showToast(nonce ? "Wallet verified with Basin" : "Wallet ownership verified locally");
    if (nonce) await loadDashboard(account);
    else showApiUnavailable(apiConfigurationError || "Rewards need a configured Basin API and server-verified wallet session.");
    setTimeout(() => $("resultTitle").focus(), 0);
  } catch (error) {
    const rejected = isRejected(error);
    $("authStatusChip").innerHTML = `<span></span><b>${rejected ? "Rejected" : "Failed"}</b>`;
    $("authStatus").textContent = rejected ? "Signature request was rejected. No verification was recorded." : error?.message || "Signature verification failed.";
    showToast(rejected ? "Signature rejected" : "Verification failed");
  } finally {
    const connectedAddress = $("headerWallet").dataset.address || "";
    $("signBtn").disabled = !provider || connectedAddress.toLowerCase() !== selectedAddress.toLowerCase();
    $("signBtn").querySelector("span").textContent = "Sign message";
  }
}

function validateAddress(value) {
  return /^0x[0-9a-fA-F]{40}$/.test(value.trim());
}

function clearConnection() {
  clearMobileLaunch();
  provider = null;
  activeNamespace = "";
  activeNetworkName = "";
  selectedAddress = "";
  sessionToken = "";
  dashboardRequestId += 1;
  $("headerWallet").hidden = true;
  $("navConnectBtn").hidden = false;
  $("resultScreen").hidden = true;
  $("authScreen").hidden = true;
  $("initialScreen").hidden = false;
  $("manualAddress").value = "";
  $("continueBtn").disabled = true;
  $("connectionStatus").textContent = "Connect a wallet to begin.";
  showApiUnavailable(apiConfigurationError || "Connect and verify your wallet to load rewards.");
}

async function disconnect() {
  if (!provider) return;
  try {
    await appKit?.disconnect(activeNamespace || "eip155");
  } catch (error) {
    showToast(error?.message || "Wallet disconnection failed");
    return;
  }
  clearConnection();
  showToast("Wallet disconnected");
  setTimeout(() => $("connectBtn").focus(), 0);
}

function closeMobileMenu({ restoreFocus = false } = {}) {
  const toggle = $("menuToggle");
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-label", "Open navigation menu");
  $("mainNav").classList.remove("is-open");
  if (restoreFocus) toggle.focus();
}

$("connectBtn").addEventListener("click", openModal);
$("navConnectBtn").addEventListener("click", openModal);
$("menuConnectBtn").addEventListener("click", () => {
  closeMobileMenu();
  openModal();
});
$("sheetClose").addEventListener("click", closeModal);
$("modalCancel").addEventListener("click", closeModal);
$("walletOpen").addEventListener("click", launchSelectedMobileWallet);
$("walletCopyLink").addEventListener("click", copyWalletConnectUri);
$("walletModalBackdrop").addEventListener("pointerdown", (event) => {
  if (event.target === modal) closeModal();
});
$("walletSearch").addEventListener("input", (event) => {
  const query = event.target.value;
  renderWalletRows(query);
  if (coreHelperUtil?.isMobile() && appKit && walletKitReady) {
    void searchMobileWallets(query);
  }
});
window.addEventListener("pageshow", refreshConnectedAccount);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshConnectedAccount();
});
$("menuToggle").addEventListener("click", () => {
  const expanded = $("menuToggle").getAttribute("aria-expanded") === "true";
  $("menuToggle").setAttribute("aria-expanded", String(!expanded));
  $("menuToggle").setAttribute("aria-label", expanded ? "Open navigation menu" : "Close navigation menu");
  $("mainNav").classList.toggle("is-open", !expanded);
});
$("mainNav").addEventListener("click", (event) => {
  if (event.target.closest("a")) closeMobileMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !modal.hidden) closeModal();
  if (event.key === "Escape" && $("menuToggle").getAttribute("aria-expanded") === "true") {
    closeMobileMenu({ restoreFocus: true });
  }
  if (event.key === "Tab" && !modal.hidden) {
    const focusable = [...modal.querySelectorAll("button:not(:disabled), input:not(:disabled)")];
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
});
document.addEventListener("pointerdown", (event) => {
  if ($("menuToggle").getAttribute("aria-expanded") === "true" &&
      !event.target.closest("#mainNav") && !event.target.closest("#menuToggle")) {
    closeMobileMenu();
  }
});

$("manualAddress").addEventListener("input", (event) => {
  const value = event.target.value.trim();
  const valid = validateAddress(value);
  $("continueBtn").disabled = !valid;
  $("addressError").textContent = value && !valid ? "Enter a complete 42-character Ethereum address." : "";
});
$("manualForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const address = $("manualAddress").value.trim();
  if (!validateAddress(address)) {
    $("addressError").textContent = "Enter a valid Ethereum address beginning with 0x.";
    return;
  }
  sessionToken = "";
  dashboardRequestId += 1;
  showApiUnavailable("Verify this wallet with Basin to load rewards and tasks.");
  showAuth(address);
});
$("authConnectBtn").addEventListener("click", openModal);
$("signBtn").addEventListener("click", signMessage);
$("backBtn").addEventListener("click", () => {
  $("authScreen").hidden = true;
  $("initialScreen").hidden = false;
  selectedAddress = "";
  if (provider) setStatus($("headerWallet").dataset.address);
  setTimeout(() => $("manualAddress").focus(), 0);
});
$("disconnectBtn").addEventListener("click", disconnect);
$("headerWallet").addEventListener("click", disconnect);
document.querySelectorAll(".faq-question").forEach((button) => {
  button.addEventListener("click", () => {
    const expanded = button.getAttribute("aria-expanded") === "true";
    const panel = $(button.getAttribute("aria-controls"));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    button.setAttribute("aria-expanded", String(!expanded));
    if (reduceMotion || typeof panel.animate !== "function") {
      panel.hidden = expanded;
      return;
    }
    panel.getAnimations().forEach((animation) => animation.cancel());
    if (expanded) {
      const height = panel.getBoundingClientRect().height;
      const animation = panel.animate(
        [{ height: `${height}px`, opacity: 1 }, { height: "0px", opacity: 0 }],
        { duration: 180, easing: "ease-in" },
      );
      animation.onfinish = () => {
        if (button.getAttribute("aria-expanded") === "false") panel.hidden = true;
      };
    } else {
      panel.hidden = false;
      const height = panel.scrollHeight;
      panel.animate(
        [{ height: "0px", opacity: 0 }, { height: `${height}px`, opacity: 1 }],
        { duration: 220, easing: "ease-out" },
      );
    }
  });
});

if (apiConfigurationError) showApiUnavailable(apiConfigurationError);
else if (!apiBaseUrl) showApiUnavailable("Rewards and eligibility are not yet connected to a Basin backend.");
loadLeaderboard();
