import assert from "node:assert/strict";
import test from "node:test";
import { copyWalletConnectUri, hasFreshWalletConnectUri, prefetchWalletConnectUri } from "../src/wallet-handoff.js";

const generatedUri = "wc:9d5a7190e6494125a25df9b96d60c5d5@2?relay-protocol=irn&symKey=2de418a0b69d4ec28cd758fc0b146ad8";

test("prefetch waits for and returns Reown's generated WalletConnect URI", async () => {
  const listeners = new Set();
  const state = { wcUri: undefined, wcError: false, wcPairingExpiry: undefined };
  const appKit = {
    getWalletConnectUri: () => state,
    async prefetchWalletConnectUri() {
      setTimeout(() => {
        Object.assign(state, { wcUri: generatedUri, wcPairingExpiry: Date.now() + 240_000 });
        listeners.forEach((listener) => listener());
      }, 0);
    },
    subscribeWalletConnectUri(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  assert.equal(await prefetchWalletConnectUri(appKit, { timeoutMs: 100 }), generatedUri);
});

test("copy writes the exact current Reown URI using the Clipboard API", async () => {
  let copiedValue = "";
  const uri = await copyWalletConnectUri({
    getWalletConnectUri: () => ({ wcUri: generatedUri }),
  }, {
    clipboardApi: { writeText: async (value) => { copiedValue = value; } },
    documentObject: {},
  });

  assert.equal(uri, generatedUri);
  assert.equal(copiedValue, generatedUri);
});

test("copy falls back to selecting and copying the exact URI", async () => {
  let copiedValue = "";
  let removed = false;
  const textarea = {
    style: {},
    setAttribute() {},
    focus() {},
    select() {},
    setSelectionRange() {},
    remove() { removed = true; },
  };
  const documentObject = {
    body: { append() {} },
    createElement: () => textarea,
    execCommand(command) {
      assert.equal(command, "copy");
      copiedValue = textarea.value;
      return true;
    },
  };

  await copyWalletConnectUri({
    getWalletConnectUri: () => ({ wcUri: generatedUri }),
  }, {
    clipboardApi: null,
    documentObject,
  });

  assert.equal(copiedValue, generatedUri);
  assert.equal(removed, true);
});

test("copy rejects when Reown has no current WalletConnect URI", async () => {
  let attemptedWrite = false;
  await assert.rejects(
    copyWalletConnectUri({ getWalletConnectUri: () => ({ wcUri: undefined }) }, {
      clipboardApi: { writeText: async () => { attemptedWrite = true; } },
      documentObject: {},
    }),
    /has not generated a wallet connection link/,
  );
  assert.equal(attemptedWrite, false);
});

test("expired WalletConnect pairings are not treated as ready for a handoff", () => {
  assert.equal(hasFreshWalletConnectUri({ wcUri: generatedUri, wcPairingExpiry: Date.now() - 1 }), false);
  assert.equal(hasFreshWalletConnectUri({ wcUri: generatedUri, wcPairingExpiry: Date.now() + 240_000 }), true);
});
