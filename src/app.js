import {
  WALLET_CATALOG,
  WALLETCONNECT_ENTRY,
  buildWalletBrowserLink,
  buildWalletConnectDeepLink,
  chainName,
  createWalletConnectProvider,
  discoverInjectedWallets,
  findInjectedProvider,
  isMobileEnvironment,
  isWalletInAppBrowser,
  parseChainId,
  waitForPairingUri,
  walletConnectionError,
} from "./wallet.js";

let selectedAddress = "";
let provider = null;
let providerCleanup = null;
let connectionPending = false;
let connectionAttempt = 0;
let previousFocus = null;
let sessionToken = "";
let activeNamespace = "";
let activeNetworkName = "";
let dashboardRequestId = 0;
let discoveredWallets = new Map();
let wcProvider = null;
let wcProviderPromise = null;
let modalMode = "list";
const verifyingTasks = new Set();
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");
// Public WalletConnect/Reown project id. It ships inside the client bundle by design
// (it is not a secret), and the fallback keeps deployed builds working when the build
// environment has no VITE_REOWN_PROJECT_ID, e.g. a container build with no .env file.
const DEFAULT_PROJECT_ID = "e91e29e5aeac7888a71f184e167291fd";
const projectId = (import.meta.env.VITE_REOWN_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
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
const SESSION_STORAGE_KEY = "basin.wallet.session";

const $ = (id) => document.getElementById(id);
const modal = $("walletModalBackdrop");
const walletOptions = $("walletOptions");
const mobile = isMobileEnvironment();
const walletMetadata = {
  name: "Basin Season 2",
  description: "Message-only wallet ownership verification.",
  url: window.location.origin,
  icons: [],
};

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

function setModalStatus(message) {
  $("walletModalStatus").textContent = message;
}

function resetWalletPicker() {
  modalMode = "list";
  $("walletSearch").hidden = false;
  $("modalCancel").textContent = "Cancel";
  renderWalletRows($("walletSearch").value);
}

function openModal() {
  if (connectionPending) return;
  previousFocus = document.activeElement;
  modal.hidden = false;
  $("walletSearch").value = "";
  $("walletSearch").hidden = false;
  $("modalCancel").textContent = "Cancel";
  modalMode = "list";
  renderWalletRows("");
  setModalStatus("Choose a wallet to connect securely.");
  discoverInjectedWallets({ timeout: 220 }).then((found) => {
    discoveredWallets = found;
    if (!modal.hidden && modalMode === "list") renderWalletRows($("walletSearch").value);
  });
  setTimeout(() => $("sheetClose").focus(), 0);
}

function closeModal() {
  cancelActiveConnection();
  hideWalletPicker();
}

function hideWalletPicker() {
  modal.hidden = true;
  if (previousFocus?.focus) previousFocus.focus();
}

function cancelActiveConnection() {
  if (!connectionPending) return;
  connectionAttempt += 1;
  connectionPending = false;
  provider = null;
  if (wcProvider?.disconnect) {
    wcProvider.disconnect().catch(() => {});
  }
  resetWalletPicker();
  setModalStatus("Choose a wallet to connect securely.");
}

function makeWalletRow(wallet, { detected = false, label = "", disabled = false, action = "select", href = "", target = "" } = {}) {
  const button = document.createElement(href ? "a" : "button");
  if (href) {
    // A real link keeps the deep-link navigation a user gesture the browser can honour.
    button.href = href;
    if (target) {
      button.target = target;
      button.rel = "noopener noreferrer";
    }
  } else {
    button.type = "button";
    button.disabled = disabled;
  }
  button.className = "wallet-row";
  button.dataset.wallet = wallet.id;
  button.dataset.action = action;
  const logo = document.createElement("span");
  logo.className = "wallet-row__logo";
  logo.setAttribute("aria-hidden", "true");
  logo.textContent = wallet.short;
  const name = document.createElement("span");
  name.className = "wallet-row__name";
  name.textContent = label || wallet.name;
  if (detected) name.textContent = `${label || wallet.name} · Detected`;
  const arrow = document.createElement("span");
  arrow.className = "wallet-row__arrow";
  arrow.setAttribute("aria-hidden", "true");
  arrow.textContent = "→";
  button.append(logo, name, arrow);
  return button;
}

function renderWalletRows(query = "") {
  if (modalMode !== "list") return;
  walletOptions.replaceChildren();
  const normalized = query.trim().toLowerCase();
  const detected = (wallet) => Boolean(findInjectedProvider(wallet, discoveredWallets));
  const entries = [
    ...WALLET_CATALOG.map((wallet) => ({ wallet, detected: detected(wallet) })),
    { wallet: WALLETCONNECT_ENTRY, detected: false },
  ]
    .filter(({ wallet }) => wallet.name.toLowerCase().includes(normalized))
    .sort((a, b) => Number(b.detected) - Number(a.detected));

  entries.forEach(({ wallet, detected: isDetected }) => {
    const button = makeWalletRow(wallet, { detected: isDetected });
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

function getWalletConnectProvider() {
  if (!/^[\da-f]{32}$/i.test(projectId)) {
    return Promise.reject(new Error("Wallet connections need a valid VITE_REOWN_PROJECT_ID. Set it in the build environment and rebuild."));
  }
  if (!wcProviderPromise) {
    wcProviderPromise = createWalletConnectProvider({ projectId, metadata: walletMetadata })
      .then((instance) => {
        wcProvider = instance;
        return instance;
      })
      .catch((error) => {
        wcProviderPromise = null;
        throw error;
      });
  }
  return wcProviderPromise;
}

function storeSession(address) {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ address, at: Date.now() }));
  } catch {
    // Session restore is a convenience; failing to store it must not break connections.
  }
}

function clearStoredSession() {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions in private browsing modes.
  }
}

function detachProviderEvents() {
  if (!providerCleanup) return;
  try {
    providerCleanup();
  } catch {
    // Listener removal on a disconnected provider is not an error worth surfacing.
  }
  providerCleanup = null;
}

function attachProviderEvents(instance) {
  detachProviderEvents();
  const onAccountsChanged = (accounts) => {
    const next = Array.isArray(accounts) ? accounts[0] : accounts;
    if (!next) {
      detachProviderEvents();
      clearConnection();
      showToast("Wallet disconnected");
      return;
    }
    if (selectedAddress && next.toLowerCase() === selectedAddress.toLowerCase()) return;
    sessionToken = "";
    dashboardRequestId += 1;
    selectedAddress = next;
    setStatus(next, `Wallet account changed to ${formatAddress(next)}. Verify ownership again.`);
    showAuth(next);
    showApiUnavailable("Account changed. Verify the new wallet to load its rewards.");
    showToast("Account changed. Verify the new wallet to continue.");
  };
  const onChainChanged = (chainId) => {
    const numeric = parseChainId(chainId);
    const address = $("headerWallet").dataset.address || "";
    activeNetworkName = chainName(numeric);
    if (!address) return;
    if (activeNetworkName) {
      setStatus(address);
      showToast(`Network: ${activeNetworkName}`);
    } else {
      setStatus(address, `Connected on unsupported network ${Number.isFinite(numeric) ? numeric : "unknown"}.`);
      showToast("This wallet switched to an unsupported network.");
    }
  };
  const onDisconnect = () => {
    detachProviderEvents();
    clearConnection();
    showToast("Wallet disconnected");
  };
  instance.on?.("accountsChanged", onAccountsChanged);
  instance.on?.("chainChanged", onChainChanged);
  instance.on?.("disconnect", onDisconnect);
  providerCleanup = () => {
    instance.removeListener?.("accountsChanged", onAccountsChanged);
    instance.removeListener?.("chainChanged", onChainChanged);
    instance.removeListener?.("disconnect", onDisconnect);
  };
}

function getSolanaProvider() {
  if (window.phantom?.solana?.isPhantom) return window.phantom.solana;
  if (window.solana?.isPhantom) return window.solana;
  return null;
}

async function renderQrCode(uri, container) {
  try {
    const module = await import("qrcode");
    const QRCode = module.default || module;
    const dataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 220 });
    const image = document.createElement("img");
    image.src = dataUrl;
    image.width = 220;
    image.height = 220;
    image.alt = "WalletConnect connection QR code";
    container.replaceChildren(image);
  } catch {
    container.remove();
  }
}

function showHandoff(wallet, uri) {
  modalMode = "handoff";
  $("walletSearch").hidden = true;
  $("modalCancel").textContent = "Cancel connection";
  walletOptions.replaceChildren();

  const isGeneric = wallet.id === WALLETCONNECT_ENTRY.id;
  const deepLink = isGeneric || !mobile ? "" : buildWalletConnectDeepLink(wallet, uri);
  const browserLink = isGeneric || !mobile || deepLink ? "" : buildWalletBrowserLink(wallet);
  const openHref = deepLink || browserLink;

  if (openHref) {
    // Open the wallet in its own tab. Navigating this tab to the deep link unloads the
    // page, which tears down the live WalletConnect relay and drops the pending pairing.
    const openButton = makeWalletRow(wallet, {
      label: `Open ${wallet.name}`,
      action: "open",
      href: openHref,
      target: "_blank",
    });
    openButton.addEventListener("click", () => {
      setModalStatus(`Waiting for ${wallet.name} to approve. Keep this tab open; choose the link again if the app did not open.`);
    });
    walletOptions.append(openButton);
    setModalStatus(`Connection request ready. Open ${wallet.name} and approve it. If the app does not open, copy the link below.`);

    if (mobile && wallet.browser) {
      // A WalletConnect deep link only finishes if the relay handshake completes while the
      // browser tab is backgrounded, which is where phones give up. Opening Basin inside the
      // wallet's own browser exposes an injected provider, so the connection needs no relay
      // pairing at all. Keep both actions so one of them always works.
      const browserButton = makeWalletRow(wallet, {
        label: `Open in ${wallet.name} browser`,
        action: "browser",
        href: buildWalletBrowserLink(wallet),
        target: "_blank",
      });
      browserButton.addEventListener("click", () => {
        setModalStatus(`Opening Basin inside ${wallet.name}. Connect there — no approval handshake needed.`);
      });
      walletOptions.append(browserButton);
    }
  } else if (mobile) {
    setModalStatus(`Copy the connection link and paste it into ${wallet.name}.`);
  } else {
    setModalStatus(`Scan this QR code with ${isGeneric ? "your wallet" : wallet.name} to approve the connection.`);
  }

  if (!mobile) {
    const qrPanel = document.createElement("div");
    qrPanel.className = "address-summary";
    const caption = document.createElement("span");
    caption.textContent = "Connection QR code";
    const holder = document.createElement("div");
    qrPanel.append(caption, holder);
    walletOptions.append(qrPanel);
    renderQrCode(uri, holder);
  }

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "text-button";
  copyButton.textContent = "Copy connection link";
  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(uri);
      showToast("Connection link copied");
    } catch {
      showToast("Copy failed. Select the link manually and try again.");
    }
  });
  walletOptions.append(copyButton);
}

function completeConnection(address, chainId, wallet) {
  const numeric = parseChainId(chainId);
  activeNetworkName = activeNamespace === "solana" ? "Solana" : chainName(numeric);
  sessionToken = "";
  hideWalletPicker();
  resetWalletPicker();
  setStatus(address);
  showAuth(address);
  if (activeNamespace === "eip155" && !activeNetworkName) {
    $("connectionStatus").textContent =
      `Connected: ${formatAddress(address)} on unsupported network ${Number.isFinite(numeric) ? numeric : "unknown"}`;
    showToast("This wallet is on an unsupported network. Switch networks in your wallet.");
  } else {
    showToast(`Connected ${formatAddress(address)}${activeNetworkName ? ` on ${activeNetworkName}` : ""}.`);
  }
  if (wallet?.id) storeSession(address);
}

async function connectWithInjectedProvider(wallet, injected, attempt) {
  const accounts = await injected.request({ method: "eth_requestAccounts" });
  if (attempt !== connectionAttempt) return;
  const address = Array.isArray(accounts) ? accounts[0] : "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(address || "")) {
    throw new Error(`${wallet.name} did not return an account.`);
  }
  activeNamespace = "eip155";
  provider = injected;
  attachProviderEvents(injected);
  const chainId = await injected.request({ method: "eth_chainId" }).catch(() => "0x1");
  if (attempt !== connectionAttempt) return;
  completeConnection(address, chainId, wallet);
}

async function connectWithSolanaProvider(wallet, attempt) {
  const solana = getSolanaProvider();
  if (!solana) throw new Error(`${wallet.name} does not expose a Solana provider in this browser.`);
  const result = await solana.connect();
  if (attempt !== connectionAttempt) return;
  const address = result?.publicKey?.toString?.() || solana.publicKey?.toString?.() || "";
  if (!address) throw new Error(`${wallet.name} did not return a Solana account.`);
  activeNamespace = "solana";
  provider = {
    request: async ({ method }) => {
      if (method === "solana_accounts") return [address];
      throw new Error("This Solana wallet only supports account access in Basin.");
    },
    on: () => {},
    removeListener: () => {},
  };
  solana.on?.("accountChanged", (publicKey) => {
    if (!publicKey) {
      clearConnection();
      showToast("Wallet disconnected");
      return;
    }
    const next = publicKey.toString();
    if (selectedAddress === next) return;
    selectedAddress = next;
    sessionToken = "";
    setStatus(next, `Solana wallet account changed to ${formatAddress(next)}.`);
    showAuth(next);
    showToast("Solana account changed.");
  });
  completeConnection(address, "solana", wallet);
}

async function connectWithWalletConnect(wallet, attempt) {
  const instance = await getWalletConnectProvider();
  if (attempt !== connectionAttempt) return;
  provider = instance;
  const uriPromise = waitForPairingUri(instance);
  const approval = instance.connect({ chains: [1] });
  approval.catch(() => {});
  const outcome = await Promise.race([
    uriPromise.then((uri) => ({ uri })),
    approval.then(() => ({ uri: "" })),
  ]);
  if (attempt !== connectionAttempt) return;
  if (outcome.uri) showHandoff(wallet, outcome.uri);
  await approval;
  if (attempt !== connectionAttempt) return;
  activeNamespace = "eip155";
  attachProviderEvents(instance);
  const accounts = await instance.request({ method: "eth_accounts" });
  const address = Array.isArray(accounts) ? accounts[0] : "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(address || "")) {
    throw new Error(`${wallet.name} did not return an account.`);
  }
  completeConnection(address, instance.chainId ?? "0x1", wallet);
}

function hasWalletConnectStorage() {
  try {
    return Object.keys(localStorage).some((key) => key.startsWith("wc@"));
  } catch {
    return false;
  }
}

async function restoreWalletConnectSession() {
  let stored = null;
  try {
    stored = JSON.parse(localStorage.getItem(SESSION_STORAGE_KEY) || "null");
  } catch {
    stored = null;
  }
  // A wallet approval performed in another tab or app can come back as a fresh page
  // load. Restore that live session even when no address was stored yet.
  if (!stored?.address && !hasWalletConnectStorage()) return;
  try {
    const instance = await getWalletConnectProvider();
    if (!instance.session) {
      clearStoredSession();
      return;
    }
    const accounts = await instance.request({ method: "eth_accounts" });
    const address = Array.isArray(accounts) ? accounts[0] : "";
    if (!/^0x[0-9a-fA-F]{40}$/.test(address || "")) {
      clearStoredSession();
      return;
    }
    activeNamespace = "eip155";
    provider = instance;
    attachProviderEvents(instance);
    completeConnection(address, instance.chainId ?? "0x1", { id: "walletconnect" });
  } catch {
    clearStoredSession();
  }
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

// If the pairing URI does not arrive quickly (relay or attestation requests can be
// blocked on some networks), replace the disabled "Preparing…" row with real actions
// so the modal is never a dead end.
function showPendingFallback(wallet, attempt) {
  if (attempt !== connectionAttempt || modalMode !== "connecting") return;
  modalMode = "handoff";
  $("modalCancel").textContent = "Cancel connection";
  const rows = [];
  const browserLink = wallet.id === WALLETCONNECT_ENTRY.id ? "" : buildWalletBrowserLink(wallet);
  if (browserLink) {
    // No pairing URI arrived, so the WalletConnect deep link would have nothing to approve.
    // The only action that can still connect is opening Basin inside the wallet's own
    // browser, where the wallet injects a provider and no relay handshake is needed.
    const openRow = makeWalletRow(wallet, {
      label: `Open in ${wallet.name} browser`,
      action: "browser",
      href: browserLink,
      target: "_blank",
    });
    openRow.addEventListener("click", () => {
      setModalStatus(
        `Opening Basin inside ${wallet.name}. Connect there — the wallet connects directly, no approval handshake.`,
      );
    });
    rows.push(openRow);
  }
  const retryRow = document.createElement("button");
  retryRow.type = "button";
  retryRow.className = "wallet-row";
  retryRow.dataset.action = "retry";
  retryRow.textContent = "Try again";
  retryRow.addEventListener("click", () => {
    connectionPending = false;
    connectionAttempt += 1;
    connectWallet(wallet);
  });
  rows.push(retryRow);
  walletOptions.replaceChildren(...rows);
  setModalStatus(
    `The ${wallet.name} approval handshake did not answer. Open Basin inside ${wallet.name} to connect directly, or try again.`,
  );
}

async function connectWallet(wallet) {
  if (connectionPending) return;
  connectionPending = true;
  const attempt = ++connectionAttempt;
  modalMode = "connecting";
  $("walletSearch").hidden = true;
  walletOptions.replaceChildren(makeWalletRow(wallet, { label: `Preparing ${wallet.name}…`, disabled: true }));
  setModalStatus(`Preparing a secure ${wallet.name} connection…`);
  const pendingFallback = setTimeout(() => showPendingFallback(wallet, attempt), 5000);

  try {
    if (wallet.id !== WALLETCONNECT_ENTRY.id) {
      discoveredWallets = await discoverInjectedWallets({ timeout: 250 });
      if (attempt !== connectionAttempt) return;
      const injected = findInjectedProvider(wallet, discoveredWallets)?.provider;
      if (injected) {
        await connectWithInjectedProvider(wallet, injected, attempt);
        return;
      }
      // Wallet in-app browsers often expose window.ethereum without EIP-6963
      // metadata. Only that wallet's own browser may answer for it; another
      // injected wallet must not silently connect instead of the chosen one.
      if (typeof window !== "undefined" && window.ethereum && isWalletInAppBrowser(wallet)) {
        await connectWithInjectedProvider(wallet, window.ethereum, attempt);
        return;
      }
      if (wallet.solana && getSolanaProvider()) {
        await connectWithSolanaProvider(wallet, attempt);
        return;
      }
      if (!wallet.mobile && !wallet.browser) {
        throw new Error(`${wallet.name} was not detected in this browser. Install the wallet extension or open Basin inside the ${wallet.name} app.`);
      }
    }
    await connectWithWalletConnect(wallet, attempt);
  } catch (error) {
    if (attempt !== connectionAttempt) return;
    provider = null;
    modalMode = "list";
    $("walletSearch").hidden = false;
    resetWalletPicker();
    const message = walletConnectionError(error, wallet.name);
    setModalStatus(message);
    showToast(message);
  } finally {
    clearTimeout(pendingFallback);
    if (attempt === connectionAttempt) connectionPending = false;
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
  detachProviderEvents();
  provider = null;
  clearStoredSession();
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
    if (typeof provider.disconnect === "function") {
      await provider.disconnect();
    }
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
$("walletModalBackdrop").addEventListener("pointerdown", (event) => {
  if (event.target === modal) closeModal();
});
$("walletSearch").addEventListener("input", (event) => renderWalletRows(event.target.value));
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
restoreWalletConnectSession();
loadLeaderboard();
