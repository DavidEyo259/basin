import { recoverMessageAddress } from "viem";

const STORAGE_KEY = "basin-season-2-verification";
let selectedAddress = "";
let provider = null;
let connectionPending = false;
let previousFocus = null;
let walletConnectProvider = null;

const $ = (id) => document.getElementById(id);
const modal = $("walletModalBackdrop");
const walletOptions = $("walletOptions");

const wallets = [
  { id: "walletconnect", name: "WalletConnect", short: "W", getProvider: null },
  { id: "metamask", name: "MetaMask", short: "M", getProvider: () => getEthereumProviders().find((p) => p.isMetaMask && !p.isRabby) },
  { id: "trust", name: "Trust Wallet", short: "T", getProvider: () => getEthereumProviders().find((p) => p.isTrust) },
  { id: "coinbase", name: "Coinbase Wallet", short: "C", getProvider: () => window.coinbaseWalletExtension || getEthereumProviders().find((p) => p.isCoinbaseWallet) },
  { id: "phantom", name: "Phantom", short: "P", getProvider: () => window.phantom?.ethereum || getEthereumProviders().find((p) => p.isPhantom) },
  { id: "rainbow", name: "Rainbow", short: "R", getProvider: () => getEthereumProviders().find((p) => p.isRainbow) },
  { id: "binance", name: "Binance Wallet", short: "B", getProvider: () => getEthereumProviders().find((p) => p.isBinance || p.isBinanceWallet) },
  { id: "okx", name: "OKX Wallet", short: "O", getProvider: () => window.okxwallet || getEthereumProviders().find((p) => p.isOkxWallet || p.isOKExWallet) },
];

function getEthereumProviders() {
  if (!window.ethereum) return [];
  return Array.isArray(window.ethereum.providers) ? window.ethereum.providers : [window.ethereum];
}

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
  $("headerWallet").hidden = false;
  $("headerAddress").textContent = formatAddress(address);
  $("headerWallet").dataset.address = address;
  $("connectionStatus").textContent = state === "connected" ? `Connected: ${formatAddress(address)}` : state;
}

function openModal() {
  if (connectionPending) return;
  previousFocus = document.activeElement;
  modal.hidden = false;
  $("walletSearch").value = "";
  renderWalletRows("");
  const available = getEthereumProviders().length;
  $("walletModalStatus").textContent = available
    ? "Detected wallet providers are ready."
    : "No injected wallet detected. Install a wallet or open this page in a wallet browser.";
  setTimeout(() => $("sheetClose").focus(), 0);
}

function closeModal() {
  modal.hidden = true;
  if (previousFocus?.focus) previousFocus.focus();
}

function renderWalletRows(query = "") {
  walletOptions.replaceChildren();
  const normalized = query.trim().toLowerCase();
  wallets.filter((wallet) => wallet.name.toLowerCase().includes(normalized)).forEach((wallet) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "wallet-row";
    button.dataset.wallet = wallet.id;
    button.innerHTML = `
      <span class="wallet-row__logo" aria-hidden="true">${wallet.short}</span>
      <span class="wallet-row__name">${wallet.name}</span>
      <span class="wallet-row__arrow" aria-hidden="true">→</span>`;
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

function buildMessage(address) {
  return `Basin Season 2 wallet ownership verification\nAddress: ${address}\nPurpose: Prove control of this wallet.\nThis signature is message-only and does not authorize any transaction, transfer, token approval, or contract permission.`;
}

function showAuth(address) {
  selectedAddress = address;
  $("initialScreen").hidden = true;
  $("resultScreen").hidden = true;
  $("authScreen").hidden = false;
  $("authAddressPreview").textContent = address;
  $("authMessagePreview").textContent = buildMessage(address);
  $("authStatusChip").queryContent = "Pending";
  $("authStatusChip").innerHTML = "<span></span><b>Pending</b>";
  $("authStatus").textContent = "Waiting for wallet signature.";
  $("signBtn").disabled = !provider;
  $("authConnectBtn").hidden = Boolean(provider);
  setTimeout(() => $("authTitle").focus(), 0);
}

async function connectWallet(wallet) {
  if (connectionPending) return;
  connectionPending = true;
  const row = [...walletOptions.querySelectorAll(".wallet-row")].find((item) => item.dataset.wallet === wallet.id);
  if (row) row.disabled = true;
  $("walletModalStatus").textContent = `Waiting for ${wallet.name} approval…`;

  try {
    if (wallet.id === "walletconnect") {
      await connectWalletConnect();
      return;
    }
    const detected = wallet.getProvider();
    if (!detected) throw new Error(`${wallet.name} was not detected. Open this page in that wallet browser or install the extension.`);
    provider = detected;
    const accounts = await provider.request({ method: "eth_requestAccounts" });
    const address = Array.isArray(accounts) ? accounts[0] : null;
    if (!address) throw new Error("No account was returned.");
    const chainId = await provider.request({ method: "eth_chainId" }).catch(() => null);
    if (chainId) {
      const network = Number.parseInt(chainId, 16);
      const supported = [1, 10, 137, 8453, 42161];
      if (!supported.includes(network)) {
        throw new Error("Unsupported network. Switch the wallet to Ethereum, Base, Optimism, Polygon, or Arbitrum before continuing.");
      }
    }
    closeModal();
    setStatus(address);
    showAuth(address);
  } catch (error) {
    const message = error?.code === 4001
      ? "Connection was rejected."
      : error?.message || "The wallet could not be connected.";
    $("walletModalStatus").textContent = message;
    showToast(error?.code === 4001 ? "Connection rejected" : "Wallet unavailable");
  } finally {
    connectionPending = false;
    if (row) row.disabled = false;
  }
}

async function connectWalletConnect() {
  $("walletModalStatus").textContent = "Opening WalletConnect…";
  try {
    const projectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID;
    if (!projectId) {
      throw new Error("WalletConnect is not configured. Use an injected wallet or set VITE_WALLETCONNECT_PROJECT_ID.");
    }
    const { default: EthereumProvider } = await import("@walletconnect/ethereum-provider");
    walletConnectProvider = await EthereumProvider.init({
      projectId,
      chains: [1],
      optionalChains: [8453, 10, 137, 42161],
      showQrModal: true,
    });
    await walletConnectProvider.enable();
    const address = walletConnectProvider.accounts[0];
    if (!address) throw new Error("No account was returned.");
    provider = walletConnectProvider;
    closeModal();
    setStatus(address);
    showAuth(address);
  } catch (error) {
    const message = error?.code === 4001 || error?.message?.includes("rejected")
      ? "Connection was rejected."
      : error?.message || "WalletConnect could not start.";
    $("walletModalStatus").textContent = message;
  } finally {
    connectionPending = false;
  }
}

async function signMessage() {
  if (!provider || !selectedAddress) return;
  if ($("signBtn").disabled) return;
  $("signBtn").disabled = true;
  $("authStatusChip").innerHTML = "<span></span><b>Signing</b>";
  $("authStatus").textContent = "Approve the readable message in your wallet.";

  try {
    const accounts = await provider.request({ method: "eth_accounts" });
    const account = Array.isArray(accounts) ? accounts[0] : null;
    if (!account) throw new Error("The wallet is disconnected.");
    if (account.toLowerCase() !== selectedAddress.toLowerCase()) {
      throw new Error("The connected account changed. Reconnect the matching address.");
    }

    const message = buildMessage(account);
    let signature;
    try {
      signature = await provider.request({ method: "personal_sign", params: [message, account] });
    } catch (error) {
      if (error?.code === 4001) throw error;
      throw error;
    }
    if (!/^0x[0-9a-fA-F]+$/.test(signature)) throw new Error("The wallet returned an invalid signature.");

    const recovered = await recoverMessageAddress({ message, signature });
    if (recovered.toLowerCase() !== account.toLowerCase()) {
      throw new Error("Signature verification failed. The signature does not match this address.");
    }

    const record = { address: account, verifiedAt: new Date().toISOString() };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    $("authStatusChip").innerHTML = "<span></span><b>Verified</b>";
    $("authStatus").textContent = "Ownership verified.";
    $("authScreen").hidden = true;
    $("resultAddress").textContent = account;
    $("resultScreen").hidden = false;
    setStatus(account);
    showToast("Wallet ownership verified");
    setTimeout(() => $("resultTitle").focus(), 0);
  } catch (error) {
    const rejected = error?.code === 4001;
    $("authStatusChip").innerHTML = "<span></span><b>Failed</b>";
    $("authStatus").textContent = rejected ? "Signature request was rejected." : error?.message || "Signature verification failed.";
    showToast(rejected ? "Signature rejected" : "Verification failed");
  } finally {
    $("signBtn").disabled = false;
  }
}

function validateAddress(value) {
  return /^0x[0-9a-fA-F]{40}$/.test(value.trim());
}

function disconnect() {
  try { walletConnectProvider?.disconnect?.(); } catch {}
  provider = null;
  walletConnectProvider = null;
  selectedAddress = "";
  localStorage.removeItem(STORAGE_KEY);
  $("headerWallet").hidden = true;
  $("resultScreen").hidden = true;
  $("initialScreen").hidden = false;
  $("manualAddress").value = "";
  $("continueBtn").disabled = true;
  $("connectionStatus").textContent = "Connect an installed wallet to begin.";
  showToast("Wallet disconnected");
  setTimeout(() => $("connectBtn").focus(), 0);
}

$("connectBtn").addEventListener("click", openModal);
$("sheetClose").addEventListener("click", closeModal);
$("modalCancel").addEventListener("click", closeModal);
$("walletModalBackdrop").addEventListener("pointerdown", (event) => {
  if (event.target === modal) closeModal();
});
$("walletSearch").addEventListener("input", (event) => renderWalletRows(event.target.value));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !modal.hidden) closeModal();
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
  provider = null;
  showAuth(address);
});

$("authConnectBtn").addEventListener("click", openModal);
$("signBtn").addEventListener("click", signMessage);
$("backBtn").addEventListener("click", () => {
  $("authScreen").hidden = true;
  $("initialScreen").hidden = false;
  selectedAddress = "";
  setTimeout(() => $("manualAddress").focus(), 0);
});
$("disconnectBtn").addEventListener("click", disconnect);
$("headerWallet").addEventListener("click", disconnect);

for (const listener of ["accountsChanged", "chainChanged", "disconnect"]) {
  getEthereumProviders().forEach((p) => p?.on?.(listener, (...args) => {
    if (listener === "accountsChanged") {
      const [accounts] = args;
      if (!accounts?.length) disconnect();
      else if (selectedAddress && accounts[0].toLowerCase() !== selectedAddress.toLowerCase()) {
        $("authStatus").textContent = "The connected account changed. Reconnect the matching address.";
        $("signBtn").disabled = true;
      }
    }
    if (listener === "disconnect") disconnect();
  }));
}

window.addEventListener("load", () => {
  try {
    const record = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (record?.address && /^0x[0-9a-fA-F]{40}$/.test(record.address)) {
      selectedAddress = record.address;
      $("resultAddress").textContent = record.address;
      $("initialScreen").hidden = true;
      $("resultScreen").hidden = false;
      setStatus(record.address);
    }
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
});
