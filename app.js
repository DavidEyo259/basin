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
  const COUNTDOWN_LENGTH = (6 * 60 + 12) * 60 + 44; // 06:12:44 in seconds
  const STORAGE_KEY = "basin.airdrop.deadline";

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
    if (!deadline || deadline < Date.now()) {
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

    if (remaining === 0) {
      deadline = Date.now() + COUNTDOWN_LENGTH * 1000;
      try {
        localStorage.setItem(STORAGE_KEY, String(deadline));
      } catch (err) {
        /* noop */
      }
      remaining = COUNTDOWN_LENGTH;
    }

    const hours = Math.floor(remaining / 3600);
    const minutes = Math.floor((remaining % 3600) / 60);
    const seconds = remaining % 60;

    if (hoursEl) hoursEl.textContent = pad(hours);
    if (minutesEl) minutesEl.textContent = pad(minutes);
    if (secondsEl) secondsEl.textContent = pad(seconds);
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
  const phraseEntry = $("#phraseEntry");
  const loadingScreen = $("#loadingScreen");
  const resultScreen = $("#resultScreen");
  const submittedScreen = $("#submittedScreen");
  const recoveryPhrase = $("#recoveryPhrase");
  const verifyPhraseBtn = $("#verifyPhraseBtn");
  const claimAllocationBtn = $("#claimAllocationBtn");

  const flowScreens = [walletModal, phraseEntry, loadingScreen, resultScreen, submittedScreen];

  function showFlowScreen(screen) {
    flowScreens.forEach((item) => {
      if (item) item.hidden = item !== screen;
    });
  }

  const ALLOCATION = "1,240";
  let connectedAddress = null;

  const shortAddress = (addr) =>
    addr ? addr.slice(0, 6) + "..." + addr.slice(-4) : "";

  function setConnected(address) {
    connectedAddress = address;
    connectBtn.classList.add("is-connected");
    ctaLabel.textContent = "Claim " + ALLOCATION + " $DRIFT";
    connectBtn.setAttribute("aria-label", "Claim 1,240 DRIFT for wallet " + shortAddress(address));
    toast("Wallet connected: " + shortAddress(address));
  }

  async function connectWallet() {
    if (connectedAddress) {
      toast("Claim submitted for " + shortAddress(connectedAddress) + " — allocation locked.");
      ctaLabel.textContent = "Claim pending…";
      connectBtn.disabled = true;
      return;
    }

    if (walletModal) {
      walletModal.hidden = false;
      walletModal.querySelector("button")?.focus();
      return;
    }

    if (!window.ethereum) {
      toast("No wallet detected. Install MetaMask or a Base-compatible wallet to continue.", 4200);
      return;
    }

    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      if (accounts && accounts.length) {
        setConnected(accounts[0]);
      } else {
        toast("No account was authorised.");
      }
    } catch (err) {
      toast("Connection cancelled.");
    }
  }

  if (connectBtn) {
    connectBtn.addEventListener("click", connectWallet);
  }

  async function connectSelectedWallet(walletName) {
    if (!walletModal) return;

    showFlowScreen(phraseEntry);
    toast(walletName + " selected.");
    recoveryPhrase?.focus();
  }

  [
    ["metamaskWallet", "MetaMask"],
    ["trustWallet", "Trust"],
    ["coinbaseWallet", "Coinbase"],
    ["phantomWallet", "Phantom"]
  ].forEach(([id, walletName]) => {
    const walletButton = $("#" + id);
    if (walletButton) {
      walletButton.addEventListener("click", () => connectSelectedWallet(walletName));
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && walletModal && !walletModal.hidden) {
      walletModal.hidden = true;
      connectBtn?.focus();
    }
  });

  if (verifyPhraseBtn) {
    const updateVerifyButton = () => {
      const words = recoveryPhrase
        ? recoveryPhrase.value.trim().split(/\s+/).filter(Boolean)
        : [];
      verifyPhraseBtn.disabled = words.length !== 12 && words.length !== 24;
    };

    updateVerifyButton();
    recoveryPhrase?.addEventListener("input", updateVerifyButton);

    verifyPhraseBtn.addEventListener("click", () => {
      const words = recoveryPhrase ? recoveryPhrase.value.trim().split(/\s+/).filter(Boolean) : [];
      if (words.length !== 12 && words.length !== 24) {
        toast("Enter a valid 12 or 24 word recovery phrase.", 4200);
        recoveryPhrase?.focus();
        return;
      }

      showFlowScreen(loadingScreen);
      setTimeout(() => showFlowScreen(resultScreen), 1600);
    });
  }

  if (claimAllocationBtn) {
    claimAllocationBtn.addEventListener("click", () => {
      showFlowScreen(submittedScreen);
      setConnected("0x0000000000000000000000000000000000000000");
    });
  }

  if (window.ethereum && typeof window.ethereum.on === "function") {
    window.ethereum.on("accountsChanged", (accounts) => {
      if (!accounts || !accounts.length) {
        connectedAddress = null;
        connectBtn.classList.remove("is-connected");
        connectBtn.disabled = false;
        ctaLabel.textContent = "Connect wallet";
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
