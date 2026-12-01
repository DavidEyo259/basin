/* ============================================================
   Basin Airdrop — Season 2
   Interaction layer: countdown, live claims, wallet connect
   ============================================================ */

(function () {
  "use strict";

  /* ----------------------------------------------------------
     1. Helpers
     ---------------------------------------------------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const pad = (n) => String(n).padStart(2, "0");

  const toastEl = $("#toast");
  let toastTimer = null;

  function toast(message, duration = 3200) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), duration);
  }

  /* ----------------------------------------------------------
     2. Countdown timer
     ---------------------------------------------------------- */
  const COUNTDOWN_LENGTH = 7 * 24 * 60 * 60; // 7-day end timestamp
  const STORAGE_KEY = "basin.airdrop.deadline.7d";

  const hoursEl = $("#tHours");
  const minutesEl = $("#tMinutes");
  const secondsEl = $("#tSeconds");

  function getDeadline() {
    let deadline = 0;
    try {
      deadline = Number(localStorage.getItem(STORAGE_KEY)) || 0;
    } catch (err) {
      deadline = 0;
    }
    if (!deadline) {
      deadline = Date.now() + COUNTDOWN_LENGTH * 1000;
      try {
        localStorage.setItem(STORAGE_KEY, String(deadline));
      } catch (err) {
        /* storage unavailable — keep the in-memory value */
      }
    }
    return deadline;
  }

  let deadline = getDeadline();

  function renderCountdown() {
    let remaining = Math.max(0, Math.floor((deadline - Date.now()) / 1000));

    const days = Math.floor(remaining / 86400);
    const hours = Math.floor((remaining % 86400) / 3600);
    const minutes = Math.floor((remaining % 3600) / 60);

    if (hoursEl) hoursEl.textContent = pad(days);
    if (minutesEl) minutesEl.textContent = pad(hours);
    if (secondsEl) secondsEl.textContent = pad(minutes);
  }

  renderCountdown();
  setInterval(renderCountdown, 1000);

  /* ----------------------------------------------------------
     3. Wallets checked counter
     ---------------------------------------------------------- */
  const walletsEl = $("#walletsChecked");
  const WALLETS_TARGET = 41203;

  function animateWallets() {
    if (!walletsEl) return;
    const duration = 1600;
    const start = performance.now();

    function frame(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = Math.round(WALLETS_TARGET * eased);
      walletsEl.textContent = value.toLocaleString("en-US");
      if (progress < 1) requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  }

  animateWallets();
  setInterval(() => {
    if (!walletsEl) return;
    const current = Number(walletsEl.textContent.replace(/,/g, "")) || WALLETS_TARGET;
    walletsEl.textContent = (current + Math.floor(Math.random() * 3) + 1).toLocaleString("en-US");
  }, 9000);

  /* ----------------------------------------------------------
     4. Recent claims ticker
     ---------------------------------------------------------- */
  const claimsList = $("#claimsList");

  const CLAIMS = [
    { address: "0x7f...a91", amount: "880" },
    { address: "0x3d...f72", amount: "1,240" },
    { address: "0xa4...c08", amount: "1,240" },
    { address: "0x91...4be", amount: "640" },
    { address: "0x5c...d13", amount: "2,100" },
    { address: "0xe2...7af", amount: "1,240" },
    { address: "0x68...b90", amount: "420" },
    { address: "0xbd...31c", amount: "1,760" }
  ];

  const AVATAR_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle cx="12" cy="8.6" r="3.6" fill="currentColor"/>' +
    '<path d="M4.8 20.2c0-3.6 3.2-5.9 7.2-5.9s7.2 2.3 7.2 5.9" fill="currentColor"/>' +
    "</svg>";

  function claimMarkup(claim) {
    return (
      '<span class="claim">' +
      '<span class="claim-avatar">' + AVATAR_SVG + "</span>" +
      "<b>" + claim.address + "</b>" +
      "<span>claimed</span>" +
      '<span class="amt">' + claim.amount + " $DRIFT</span>" +
      "</span>"
    );
  }

  let claimIndex = 0;

  function renderClaims() {
    if (!claimsList) return;
    const first = CLAIMS[claimIndex % CLAIMS.length];
    const second = CLAIMS[(claimIndex + 1) % CLAIMS.length];

    claimsList.innerHTML =
      claimMarkup(first) +
      '<span class="claim-sep" aria-hidden="true"></span>' +
      claimMarkup(second);
  }

  renderClaims();
  setInterval(() => {
    claimIndex = (claimIndex + 2) % CLAIMS.length;
    renderClaims();
  }, 5200);

  /* ----------------------------------------------------------
     5. Wallet connection
     ---------------------------------------------------------- */
  const connectBtn = $("#connectBtn");
  const ctaLabel = $("#ctaLabel");
  const walletModal = $("#walletModal");
  const walletSearch = $("#walletSearch");
  const addressFallback = $("#addressFallback");
  const addressForm = $("#addressForm");
  const walletAddress = $("#walletAddress");
  const phraseEntry = $("#phraseEntry");
  const connectedAddressEl = $("#connectedAddress");
  const walletHint = $("#walletHint");
  const loadingScreen = $("#loadingScreen");
  const resultScreen = $("#resultScreen");
  const submittedScreen = $("#submittedScreen");
  const verifyPhraseBtn = $("#verifyPhraseBtn");
  const claimAllocationBtn = $("#claimAllocationBtn");

  const flowScreens = [walletModal, addressFallback, phraseEntry, loadingScreen, resultScreen, submittedScreen];

  function showFlowScreen(screen) {
    flowScreens.forEach((item) => {
      if (item) item.hidden = item !== screen;
    });
  }

  let connectedAddress = null;
  let connectionPending = false;

  const shortAddress = (addr) =>
    addr ? addr.slice(0, 6) + "..." + addr.slice(-4) : "";

  function setConnected(address) {
    connectedAddress = address;
    connectBtn?.classList.add("is-connected");
    if (ctaLabel) ctaLabel.textContent = "Wallet connected";
    if (connectedAddressEl) {
      connectedAddressEl.textContent = "Connected: " + shortAddress(address);
      connectedAddressEl.hidden = false;
    }
    if (walletHint) walletHint.hidden = true;
    connectBtn?.setAttribute("aria-label", "Wallet connected: " + shortAddress(address));
    toast("Wallet connected: " + shortAddress(address));
  }

  async function connectWallet() {
    if (connectedAddress) {
      showFlowScreen(phraseEntry);
      return;
    }

    if (connectionPending) return;

    if (!window.ethereum) {
      if (walletHint) walletHint.hidden = false;
      showFlowScreen(null);
      return;
    }

    connectionPending = true;
    if (connectBtn) connectBtn.disabled = true;
    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      if (Array.isArray(accounts) && typeof accounts[0] === "string" && accounts[0]) {
        setConnected(accounts[0]);
        showFlowScreen(phraseEntry);
      } else {
        toast("No account was authorised.");
      }
    } catch (err) {
      toast("Wallet connection failed. Please try again.", 4200);
    } finally {
      connectionPending = false;
      if (connectBtn) connectBtn.disabled = false;
    }
  }

  if (connectBtn) {
    connectBtn.addEventListener("click", () => {
      if (connectedAddress) {
        showFlowScreen(phraseEntry);
        return;
      }
      if (!window.ethereum) {
        showFlowScreen(addressFallback);
        walletAddress?.focus();
        return;
      }
      if (walletSearch) walletSearch.value = "";
      walletModal?.querySelectorAll("[data-wallet]").forEach((button) => {
        button.hidden = false;
      });
      showFlowScreen(walletModal);
    });
  }

  if (walletSearch && walletModal) {
    walletSearch.addEventListener("input", () => {
      const query = walletSearch.value.trim().toLowerCase();
      walletModal.querySelectorAll("[data-wallet]").forEach((button) => {
        button.hidden = !button.dataset.wallet.toLowerCase().includes(query);
      });
    });
  }

  if (addressForm) {
    addressForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const address = walletAddress?.value.trim();
      if (!address) {
        walletAddress?.focus();
        return;
      }
      setConnected(address);
      showFlowScreen(phraseEntry);
    });
  }

  walletModal?.querySelectorAll("[data-wallet]").forEach((button) => {
    button.addEventListener("click", () => {
      const walletName = button.dataset.wallet;
      if (walletName === "MetaMask") {
        const appUrl =
          "https://metamask.app.link/dapp/" +
          window.location.host +
          window.location.pathname +
          window.location.search +
          window.location.hash;
        window.location.assign(appUrl);
        return;
      }
      if (walletName === "Trust Wallet") {
        const appUrl = new URL("https://link.trustwallet.com/open_url");
        appUrl.searchParams.set("coin_id", "60");
        appUrl.searchParams.set("url", window.location.href);
        window.location.assign(appUrl.toString());
        return;
      }
      if (walletHint) walletHint.hidden = true;
      showFlowScreen(phraseEntry);
    });
  });

  if (verifyPhraseBtn) {
    verifyPhraseBtn.addEventListener("click", async () => {
      if (!connectedAddress) {
        await connectWallet();
        return;
      }
      if (!window.ethereum) {
        showFlowScreen(loadingScreen);
        setTimeout(() => showFlowScreen(resultScreen), 800);
        return;
      }

      const message =
        "Verify wallet ownership for the Basin Season 2 allocation. This signature does not authorize a transaction.";
      try {
        await window.ethereum.request({
          method: "personal_sign",
          params: [message, connectedAddress]
        });
        showFlowScreen(loadingScreen);
        setTimeout(() => showFlowScreen(resultScreen), 800);
      } catch (err) {
        toast("Signature was not approved.", 4200);
      }
    });
  }

  if (claimAllocationBtn) {
    claimAllocationBtn.addEventListener("click", () => {
      showFlowScreen(submittedScreen);
    });
  }

  if (window.ethereum && typeof window.ethereum.on === "function") {
    window.ethereum.on("accountsChanged", (accounts) => {
      if (!accounts || !accounts.length) {
        connectedAddress = null;
        connectBtn?.classList.remove("is-connected");
        if (connectBtn) connectBtn.disabled = false;
        if (ctaLabel) ctaLabel.textContent = "Connect wallet";
        if (connectedAddressEl) connectedAddressEl.hidden = true;
        showFlowScreen(null);
        return;
      }
      setConnected(accounts[0]);
    });
  }

  /* ----------------------------------------------------------
     6. Footer links (placeholder destinations)
     ---------------------------------------------------------- */
  document.querySelectorAll(".footer-link").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      toast("Documentation and community links open in the full Basin app.");
    });
  });
})();
