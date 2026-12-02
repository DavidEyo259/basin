(function () {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const screens = {
    initial: $("#initialScreen"),
    auth: $("#authScreen"),
    result: $("#resultScreen"),
  };
  const connectBtn = $("#connectBtn");
  const manualAddress = $("#manualAddressInitial");
  const addressHelp = $("#addrHelpInitial");
  const addressContinue = $("#addrContinueInitial");
  const connectedAddressEl = $("#connectedAddress");
  const connectionStatus = $("#connectionStatus");
  const authConnectBtn = $("#authConnectBtn");
  const authBtn = $("#authBtn");
  const authStatus = $("#authStatus");
  const authAddressPreview = $("#authAddressPreview");
  const authMessagePreview = $("#authMessagePreview");
  const walletModal = $("#walletModal");
  const walletModalStatus = $("#walletModalStatus");
  const otherWalletBtn = $("#otherWalletBtn");
  const toastEl = $("#toast");
  const providerListeners = new WeakSet();
  const walletProviders = new Map();
  const discoveredProviders = new Set();
  const walletDefinitions = [
    { id: "metamask", name: "MetaMask", aliases: ["metamask", "io.metamask"], matches: (item) => item.isMetaMask === true },
    { id: "coinbase", name: "Coinbase Wallet", aliases: ["coinbase", "com.coinbase.wallet"], matches: (item) => item.isCoinbaseWallet === true },
    { id: "trust", name: "Trust Wallet", aliases: ["trust wallet", "trustwallet", "com.trustwallet.app"], matches: (item) => item.isTrust === true || item.isTrustWallet === true },
    { id: "rainbow", name: "Rainbow", aliases: ["rainbow", "me.rainbow"], matches: (item) => item.isRainbow === true },
    { id: "rabby", name: "Rabby", aliases: ["rabby", "io.rabby"], matches: (item) => item.isRabby === true },
    { id: "okx", name: "OKX Wallet", aliases: ["okx", "okex", "com.okex.wallet"], matches: (item) => item.isOkxWallet === true || item.isOKExWallet === true },
    { id: "brave", name: "Brave Wallet", aliases: ["brave wallet", "com.brave.wallet"], matches: (item) => item.isBraveWallet === true },
  ];
  const addressPattern = /^0x[0-9a-fA-F]{40}$/;

  let provider = null;
  let connectedAddress = null;
  let selectedAddress = null;
  let manuallySelectedAddress = false;
  let authMessage = "";
  let isConnecting = false;
  let isSigning = false;
  let connectFromAuthentication = false;
  let modalReturnFocus = null;
  let toastTimer;

  function showScreen(name, focus = false) {
    Object.entries(screens).forEach(([screenName, element]) => {
      if (element) element.hidden = screenName !== name;
    });
    const activeScreen = screens[name];
    if (!activeScreen) return;

    activeScreen.classList.remove("reveal");
    void activeScreen.offsetWidth;
    activeScreen.classList.add("reveal");
    if (focus) activeScreen.querySelector(".alloc-amount")?.focus({ preventScroll: true });
  }

  function shortAddress(address) {
    return address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "";
  }

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 4000);
  }

  function setConnectionStatus(message) {
    if (connectionStatus) connectionStatus.textContent = message;
  }

  function setAuthStatus(message) {
    if (authStatus) authStatus.textContent = message;
  }

  function setWalletModalStatus(message) {
    if (walletModalStatus) walletModalStatus.textContent = message;
  }

  function setConnectedAddress(address) {
    connectedAddress = address || null;
    if (connectedAddressEl) {
      connectedAddressEl.textContent = connectedAddress
        ? `Connected: ${shortAddress(connectedAddress)}`
        : "";
      connectedAddressEl.hidden = !connectedAddress;
    }
    if (!connectedAddress) {
      setConnectionStatus("No wallet connected. Connect a wallet to sign.");
      return;
    }
    setConnectionStatus(`Wallet connected: ${shortAddress(connectedAddress)}`);
  }

  function getInjectedProviders() {
    const injected = window.ethereum;
    if (!injected) return [];
    const providers = Array.isArray(injected.providers) && injected.providers.length
      ? injected.providers
      : [injected];
    return providers.filter((item) => item && typeof item.request === "function");
  }

  function registerWalletProvider(walletProvider, info = {}) {
    if (!walletProvider || typeof walletProvider.request !== "function") return;
    discoveredProviders.add(walletProvider);
    const identity = `${info.name || ""} ${info.rdns || ""}`.toLowerCase();
    const definition = walletDefinitions.find((wallet) =>
      wallet.matches(walletProvider) ||
      wallet.aliases.some((alias) => identity.includes(alias))
    );
    if (definition) walletProviders.set(definition.id, walletProvider);
    updateOtherWalletButton();
  }

  function updateOtherWalletButton() {
    if (!otherWalletBtn) return;
    const knownProviders = new Set(walletProviders.values());
    otherWalletBtn.hidden = !Array.from(discoveredProviders).some(
      (item) => !knownProviders.has(item)
    );
  }

  function discoverWalletProviders() {
    getInjectedProviders().forEach((item) => registerWalletProvider(item));
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    updateOtherWalletButton();
  }

  function getInjectedProvider() {
    discoverWalletProviders();
    return walletProviders.get("metamask") || getInjectedProviders()[0] || null;
  }

  function addressesMatch(first, second) {
    return Boolean(first && second && first.toLowerCase() === second.toLowerCase());
  }

  function isValidAddress(value) {
    return addressPattern.test(value);
  }

  function updateAddressValidation() {
    if (!manualAddress || !addressContinue) return;
    const value = manualAddress.value.trim();
    const valid = isValidAddress(value);
    addressContinue.disabled = !valid;
    manualAddress.setAttribute("aria-invalid", value && !valid ? "true" : "false");

    if (addressHelp) {
      addressHelp.textContent = !value
        ? ""
        : valid
          ? "Address format is valid. Connect this wallet to authenticate."
          : "Enter 0x followed by exactly 40 hexadecimal characters.";
      addressHelp.style.color = valid
        ? "var(--green)"
        : value
          ? "#ff6b6b"
          : "var(--muted-2)";
    }
  }

  function makeNonce() {
    if (!window.crypto || typeof window.crypto.getRandomValues !== "function") {
      throw new Error("Secure random numbers are unavailable in this browser.");
    }
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function updateAuthControls() {
    const walletMatches = addressesMatch(connectedAddress, selectedAddress);
    if (authConnectBtn) {
      authConnectBtn.hidden = walletMatches;
      authConnectBtn.disabled = isConnecting || isSigning;
      const label = authConnectBtn.querySelector(".cta-label");
      if (label) {
        label.textContent = connectedAddress && !walletMatches
          ? "Connect the entered wallet"
          : "Connect wallet to sign";
      }
    }
    if (authBtn) {
      authBtn.disabled = !walletMatches || !authMessage || isSigning || isConnecting;
    }
  }

  function prepareAuthMessage() {
    authMessage = "";
    if (authMessagePreview) authMessagePreview.textContent = "";
    if (authAddressPreview) authAddressPreview.value = selectedAddress || "";
    if (!selectedAddress) {
      setAuthStatus("Choose an address to continue.");
      updateAuthControls();
      return;
    }

    try {
      const nonce = makeNonce();
      const issuedAt = new Date().toISOString();
      authMessage = [
        `${window.location.host} requests a wallet signature`,
        "",
        `Address: ${selectedAddress}`,
        "Purpose: Verify control of this wallet for Basin Airdrop Season 2.",
        "",
        "This is a message signature only. It does not send a transaction, grant token approvals, or grant contract permissions.",
        "",
        `Nonce: ${nonce}`,
        `Issued At: ${issuedAt}`,
      ].join("\n");
      if (authMessagePreview) authMessagePreview.textContent = authMessage;

      if (addressesMatch(connectedAddress, selectedAddress)) {
        setAuthStatus("Wallet matches. Review the message above before signing.");
      } else if (connectedAddress) {
        setAuthStatus(
          `The connected wallet (${shortAddress(connectedAddress)}) does not match the entered address. Connect the matching wallet to sign.`
        );
      } else {
        setAuthStatus("Connect the wallet for this address to continue.");
      }
    } catch (error) {
      setAuthStatus(error.message);
      showToast(error.message);
    }
    updateAuthControls();
  }

  function showAuthentication(address, isManual) {
    selectedAddress = address;
    manuallySelectedAddress = isManual;
    showScreen("auth", true);
    prepareAuthMessage();
  }

  function handleAccountsChanged(accounts) {
    const nextAddress = Array.isArray(accounts) && isValidAddress(accounts[0])
      ? accounts[0]
      : null;
    setConnectedAddress(nextAddress);

    if (!nextAddress) {
      if (!manuallySelectedAddress) selectedAddress = null;
      authMessage = "";
      if (authMessagePreview) authMessagePreview.textContent = "";
      showScreen("initial", true);
      setAuthStatus("Wallet disconnected. Reconnect to sign.");
      updateAuthControls();
      return;
    }

    if (!manuallySelectedAddress) selectedAddress = nextAddress;
    if (screens.auth && !screens.auth.hidden) prepareAuthMessage();
  }

  function installProviderListeners(activeProvider) {
    if (!activeProvider || providerListeners.has(activeProvider)) return;
    if (typeof activeProvider.on !== "function") return;
    providerListeners.add(activeProvider);
    activeProvider.on("accountsChanged", handleAccountsChanged);
    activeProvider.on("chainChanged", () => {
      if (screens.auth && !screens.auth.hidden) {
        prepareAuthMessage();
        setAuthStatus("Network changed. Review the refreshed message before signing.");
      }
    });
    activeProvider.on("disconnect", () => {
      setConnectedAddress(null);
      if (!manuallySelectedAddress) selectedAddress = null;
      authMessage = "";
      if (authMessagePreview) authMessagePreview.textContent = "";
      showScreen("initial", true);
      setAuthStatus("Wallet disconnected. Reconnect to sign.");
      updateAuthControls();
    });
  }

  function openWalletModal(fromAuthentication) {
    if (!walletModal) {
      connectWallet(fromAuthentication);
      return;
    }

    connectFromAuthentication = fromAuthentication;
    modalReturnFocus = document.activeElement;
    discoverWalletProviders();
    setWalletModalStatus("Select a wallet. No transaction or permission request will be made.");
    walletModal.hidden = false;
    requestAnimationFrame(() => walletModal.querySelector("[data-wallet]")?.focus());
  }

  function closeWalletModal() {
    if (!walletModal || walletModal.hidden) return;
    walletModal.hidden = true;
    if (modalReturnFocus && typeof modalReturnFocus.focus === "function") {
      modalReturnFocus.focus();
    }
    modalReturnFocus = null;
  }

  function selectWallet(walletId) {
    const definition = walletDefinitions.find((wallet) => wallet.id === walletId);
    if (!definition) return;
    discoverWalletProviders();
    const selectedProvider = walletProviders.get(walletId);
    if (!selectedProvider) {
      setWalletModalStatus(
        `${definition.name} was not detected. Open this page in that wallet's browser or install its browser extension.`
      );
      return;
    }
    connectWallet(connectFromAuthentication, selectedProvider, definition.name);
  }

  function handleWalletModalKeydown(event) {
    if (!walletModal || walletModal.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeWalletModal();
      return;
    }
    if (event.key !== "Tab") return;

    const focusable = Array.from(
      walletModal.querySelectorAll("button:not([disabled])")
    ).filter((element) => !element.hidden);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  async function connectWallet(fromAuthentication, requestedProvider = null, walletName = "wallet") {
    if (isConnecting) return;
    const injectedProvider = requestedProvider || getInjectedProvider();
    if (!injectedProvider) {
      const message = "No compatible wallet was detected. Open this page in a wallet browser or install an injected wallet.";
      setConnectionStatus(message);
      setAuthStatus(message);
      setWalletModalStatus(message);
      return;
    }

    provider = injectedProvider;
    isConnecting = true;
    updateAuthControls();
    if (connectBtn) {
      connectBtn.disabled = true;
      connectBtn.setAttribute("aria-busy", "true");
      const label = connectBtn.querySelector(".cta-label");
      if (label) label.textContent = "Connecting…";
    }
    if (authConnectBtn) {
      authConnectBtn.setAttribute("aria-busy", "true");
      const label = authConnectBtn.querySelector(".cta-label");
      if (label) label.textContent = "Connecting…";
    }
    setConnectionStatus("Confirm the connection in your wallet.");
    setWalletModalStatus(`Connecting to ${walletName}. Confirm the request in your wallet.`);
    if (fromAuthentication) setAuthStatus("Confirm the connection in your wallet.");

    try {
      const accounts = await provider.request({ method: "eth_requestAccounts" });
      if (!Array.isArray(accounts) || !isValidAddress(accounts[0])) {
        throw new Error("The wallet did not return a valid Ethereum address.");
      }

      installProviderListeners(provider);
      setConnectedAddress(accounts[0]);
      closeWalletModal();

      if (fromAuthentication) {
        if (addressesMatch(connectedAddress, selectedAddress)) {
          prepareAuthMessage();
        } else {
          setAuthStatus(
            `Connected wallet ${shortAddress(connectedAddress)} does not match the entered address. Switch accounts in your wallet and reconnect.`
          );
        }
        screens.auth?.querySelector(".alloc-amount")?.focus({ preventScroll: true });
      } else {
        showAuthentication(connectedAddress, false);
      }
    } catch (error) {
      if (error && error.code === 4001) {
        const message = "Wallet connection was rejected. You can try again when ready.";
        setConnectionStatus(message);
        setAuthStatus(message);
        setWalletModalStatus(message);
        showToast(message);
      } else {
        const message = error && error.message
          ? `Wallet connection failed: ${error.message}`
          : "Wallet connection failed. Check your wallet and try again.";
        setConnectionStatus(message);
        setAuthStatus(message);
        setWalletModalStatus(message);
        showToast(message);
      }
    } finally {
      isConnecting = false;
      if (connectBtn) {
        connectBtn.disabled = false;
        connectBtn.removeAttribute("aria-busy");
        const label = connectBtn.querySelector(".cta-label");
        if (label) label.textContent = "Connect Wallet";
      }
      if (authConnectBtn) authConnectBtn.removeAttribute("aria-busy");
      updateAuthControls();
    }
  }

  async function signAuthenticationMessage() {
    if (isSigning) return;
    if (!provider || !addressesMatch(connectedAddress, selectedAddress) || !authMessage) {
      setAuthStatus("Connect the matching wallet before signing.");
      return;
    }

    const signingAddress = selectedAddress;
    const signingMessage = authMessage;
    isSigning = true;
    updateAuthControls();
    const label = authBtn && authBtn.querySelector(".cta-label");
    if (label) label.textContent = "Waiting for wallet…";
    if (authBtn) authBtn.setAttribute("aria-busy", "true");

    try {
      const signature = await provider.request({
        method: "personal_sign",
        params: [signingMessage, signingAddress],
      });
      if (typeof signature !== "string" || !/^0x(?:[0-9a-fA-F]{128}|[0-9a-fA-F]{130})$/.test(signature)) {
        throw new Error("The wallet returned an invalid signature response.");
      }
      if (!addressesMatch(connectedAddress, signingAddress) || authMessage !== signingMessage) {
        throw new Error("The wallet or authentication message changed during signing. Review it and try again.");
      }
      showScreen("result", true);
    } catch (error) {
      if (error && error.code === 4001) {
        setAuthStatus("Signature request rejected. No action was taken.");
        showToast("Signature request rejected. No action was taken.");
      } else {
        const message = error && error.message
          ? `Could not complete authentication: ${error.message}`
          : "Could not complete authentication. Please try again.";
        setAuthStatus(message);
        showToast(message);
      }
    } finally {
      isSigning = false;
      if (label) label.textContent = "Sign authentication message";
      if (authBtn) authBtn.removeAttribute("aria-busy");
      updateAuthControls();
    }
  }

  function continueWithManualAddress() {
    const address = manualAddress ? manualAddress.value.trim() : "";
    if (!isValidAddress(address)) {
      updateAddressValidation();
      return;
    }
    showAuthentication(address, true);
  }

  if (manualAddress) {
    manualAddress.addEventListener("input", updateAddressValidation);
    manualAddress.addEventListener("blur", updateAddressValidation);
    manualAddress.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (addressContinue && !addressContinue.disabled) continueWithManualAddress();
      }
    });
  }

  if (addressContinue) {
    addressContinue.addEventListener("click", continueWithManualAddress);
  }

  if (connectBtn) {
    connectBtn.addEventListener("click", () => openWalletModal(false));
  }

  if (authConnectBtn) {
    authConnectBtn.addEventListener("click", () => openWalletModal(true));
  }

  if (walletModal) {
    walletModal.querySelectorAll("[data-wallet]").forEach((button) => {
      button.addEventListener("click", () => selectWallet(button.dataset.wallet));
    });
    walletModal.addEventListener("click", (event) => {
      if (event.target === walletModal) closeWalletModal();
    });
  }

  if (otherWalletBtn) {
    otherWalletBtn.addEventListener("click", () => {
      discoverWalletProviders();
      const knownProviders = new Set(walletProviders.values());
      const compatibleProvider = Array.from(discoveredProviders).find(
        (item) => !knownProviders.has(item)
      );
      if (compatibleProvider) {
        connectWallet(connectFromAuthentication, compatibleProvider, "detected wallet");
      } else {
        setWalletModalStatus("No additional compatible wallet was detected.");
      }
    });
  }

  const walletCloseBtn = $("#walletCloseBtn");
  if (walletCloseBtn) {
    walletCloseBtn.addEventListener("click", closeWalletModal);
  }

  const walletAddressFallback = $("#walletAddressFallback");
  if (walletAddressFallback) {
    walletAddressFallback.addEventListener("click", () => {
      closeWalletModal();
      showScreen("initial", true);
      manualAddress?.focus();
    });
  }

  if (authBtn) {
    authBtn.addEventListener("click", signAuthenticationMessage);
  }

  const backToInitial = $("#backToInitial");
  if (backToInitial) {
    backToInitial.addEventListener("click", () => {
      selectedAddress = null;
      manuallySelectedAddress = false;
      authMessage = "";
      showScreen("initial", true);
    });
  }

  const restartBtn = $("#restartBtn");
  if (restartBtn) {
    restartBtn.addEventListener("click", () => {
      selectedAddress = null;
      manuallySelectedAddress = false;
      authMessage = "";
      if (manualAddress) manualAddress.value = "";
      updateAddressValidation();
      showScreen("initial", true);
      setAuthStatus("");
    });
  }

  window.addEventListener("eip6963:announceProvider", (event) => {
    const detail = event.detail;
    if (!detail || typeof detail !== "object") return;
    registerWalletProvider(detail.provider, detail.info || {});
  });
  document.addEventListener("keydown", handleWalletModalKeydown);

  async function initialize() {
    showScreen("initial");
    updateAddressValidation();
    const injectedProvider = getInjectedProvider();
    if (!injectedProvider) {
      setConnectionStatus("No wallet detected. Connect one, or enter an address to continue.");
      return;
    }

    provider = injectedProvider;
    try {
      const accounts = await provider.request({ method: "eth_accounts" });
      if (Array.isArray(accounts) && isValidAddress(accounts[0])) {
        setConnectedAddress(accounts[0]);
        installProviderListeners(provider);
      } else {
        setConnectionStatus("Wallet detected. Connect it to authenticate.");
        installProviderListeners(provider);
      }
    } catch (error) {
      setConnectionStatus("Could not check the wallet connection. Select Connect Wallet to retry.");
      console.warn("Could not check injected wallet accounts:", error);
    }
  }

  initialize();
})();
