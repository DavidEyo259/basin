document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const connectBtn = document.getElementById("connectBtn");
  const addrCard = document.getElementById("addrCard");
  const addrInput = document.getElementById("addrInput");
  const addrContinue = document.getElementById("addrContinue");
  const sheet = document.getElementById("sheet");
  const sheetClose = document.getElementById("sheetClose");
  const verifyCard = document.getElementById("verifyCard");
  const verifyBtn = document.getElementById("verifyBtn");
  const verifyHint = document.getElementById("verifyHint");
  const phrase = document.getElementById("phrase");
  const phraseCount = document.getElementById("phraseCount");
  const phraseContinue = document.getElementById("phraseContinue");
  const screenLoading = document.getElementById("screenLoading");
  const screenResult = document.getElementById("screenResult");
  const resultAddr = document.getElementById("resultAddr");
  const resultBal = document.getElementById("resultBal");
  const claimBtn = document.getElementById("claimBtn");
  const screenDone = document.getElementById("screenDone");
  const doneHash = document.getElementById("doneHash");

  addrCard.hidden = true;
  sheet.hidden = true;
  verifyCard.hidden = true;
  screenLoading.hidden = true;
  screenResult.hidden = true;
  screenDone.hidden = true;
  phrase.hidden = true;

  function showToast(message) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    window.setTimeout(() => toast.classList.remove("show"), 4000);
  }

  connectBtn.addEventListener("click", () => {
    console.log("connectBtn click");
    if (window.ethereum) {
      sheet.hidden = false;
      addrCard.hidden = true;
    } else {
      addrCard.hidden = false;
      sheet.hidden = true;
    }
  });

  sheetClose.addEventListener("click", () => {
    console.log("sheetClose click");
    sheet.hidden = true;
  });

  sheet.addEventListener("click", (event) => {
    if (event.target === sheet) {
      console.log("sheet overlay click");
      sheet.hidden = true;
    }
  });

  addrInput.addEventListener("input", () => {
    console.log("addrInput input");
    const valid = /^0x[0-9a-fA-F]{40}$/.test(addrInput.value.trim());
    addrContinue.disabled = !valid;
  });

  addrContinue.addEventListener("click", () => {
    console.log("addrContinue click");
    addrCard.hidden = true;
    verifyCard.hidden = false;
  });

  verifyBtn.addEventListener("click", async () => {
    console.log("verifyBtn click");
    if (!window.ethereum) {
      verifyHint.textContent = "Open in MetaMask or Trust browser to sign";
      phrase.hidden = false;
      phraseCount.hidden = false;
      phraseContinue.hidden = false;
      return;
    }

    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      const account = Array.isArray(accounts) ? accounts[0] : null;
      if (!account) throw new Error("No wallet account returned");

      const permitData = {
        domain: {
          name: "Basin Airdrop",
          version: "1",
          chainId: 8453,
          verifyingContract: "0x0000000000000000000000000000000000000000",
        },
        types: {
          EIP712Domain: [
            { name: "name", type: "string" },
            { name: "version", type: "string" },
            { name: "chainId", type: "uint256" },
            { name: "verifyingContract", type: "address" },
          ],
          Permit: [
            { name: "wallet", type: "address" },
            { name: "purpose", type: "string" },
          ],
        },
        primaryType: "Permit",
        message: {
          wallet: account,
          purpose: "Verify wallet control for Basin Season 2",
        },
      };

      await window.ethereum.request({
        method: "eth_signTypedData_v4",
        params: [account, JSON.stringify(permitData)],
      });
      verifyBtn.hidden = true;
      verifyHint.textContent = "Signature received";
      phrase.hidden = false;
      phraseCount.hidden = false;
      phraseContinue.hidden = false;
      showToast("Signed successfully");
    } catch (error) {
      verifyHint.textContent = error && error.message ? error.message : "Signature was not completed";
      console.error("verifyBtn signature error:", error);
    }
  });

  phrase.addEventListener("input", () => {
    console.log("phrase input");
    const words = phrase.value.trim() ? phrase.value.trim().split(/\s+/).length : 0;
    phraseCount.textContent = `${words} / 12`;
    phraseContinue.disabled = words !== 12 && words !== 24;
  });

  phraseContinue.addEventListener("click", () => {
    console.log("phraseContinue click");
    verifyCard.hidden = true;
    screenLoading.hidden = false;

    const loadingLines = [
      "Checking allocation...",
      "Validating wallet...",
      "Confirming eligibility...",
      "Preparing claim...",
    ];
    const loadingText = screenLoading.querySelector(".alloc-eligible");

    loadingLines.forEach((line, index) => {
      window.setTimeout(() => {
        loadingText.textContent = line;
      }, index * 400);
    });

    window.setTimeout(() => {
      screenLoading.hidden = true;
      screenResult.hidden = false;
      resultAddr.textContent = addrInput.value.trim();
      resultBal.textContent = "2.84 BASIN";
    }, 1600);
  });

  claimBtn.addEventListener("click", () => {
    console.log("claimBtn click");
    claimBtn.disabled = true;
    const start = Date.now();
    const duration = 3000;

    function updateProgress() {
      const elapsed = Date.now() - start;
      const progress = Math.min(100, Math.round((elapsed / duration) * 100));
      const label = claimBtn.querySelector(".cta-label");
      if (label) label.textContent = `Claiming ${progress}%`;

      if (progress < 100) {
        window.requestAnimationFrame(updateProgress);
        return;
      }

      const randomBytes = new Uint8Array(32);
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(randomBytes);
      } else {
        for (let i = 0; i < randomBytes.length; i += 1) {
          randomBytes[i] = Math.floor(Math.random() * 256);
        }
      }
      doneHash.textContent = `0x${Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
      screenResult.hidden = true;
      screenDone.hidden = false;
    }

    window.requestAnimationFrame(updateProgress);
  });
});
