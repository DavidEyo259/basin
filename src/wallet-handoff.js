function isFreshUri(state, now = Date.now()) {
  return typeof state?.wcUri === "string" &&
    state.wcUri.startsWith("wc:") &&
    typeof state.wcPairingExpiry === "number" &&
    state.wcPairingExpiry > now + 10_000;
}

export function hasFreshWalletConnectUri(state, now = Date.now()) {
  return isFreshUri(state, now);
}

export async function prefetchWalletConnectUri(appKit, { timeoutMs = 15_000 } = {}) {
  let state = appKit.getWalletConnectUri();
  if (isFreshUri(state)) return state.wcUri;

  await appKit.prefetchWalletConnectUri();
  state = appKit.getWalletConnectUri();
  if (isFreshUri(state)) return state.wcUri;
  if (state.wcError) {
    throw new Error("Reown could not generate a wallet connection link.");
  }

  return new Promise((resolve, reject) => {
    let unsubscribe = () => {};
    let timeoutId;
    let settled = false;
    const finish = (error, uri) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      unsubscribe();
      if (error) reject(error);
      else resolve(uri);
    };
    const checkState = () => {
      const current = appKit.getWalletConnectUri();
      if (isFreshUri(current)) finish(null, current.wcUri);
      else if (current.wcError) finish(new Error("Reown could not generate a wallet connection link."));
    };

    timeoutId = setTimeout(() => {
      finish(new Error("Reown did not generate a wallet connection link in time."));
    }, timeoutMs);
    unsubscribe = appKit.subscribeWalletConnectUri(checkState) || (() => {});
    checkState();
  });
}

async function writeClipboard(text, { clipboardApi, documentObject }) {
  let clipboardError;
  try {
    if (!clipboardApi?.writeText) throw new Error("Clipboard API is unavailable.");
    await clipboardApi.writeText(text);
    return;
  } catch (error) {
    clipboardError = error;
  }

  if (!documentObject?.body || !documentObject.createElement || !documentObject.execCommand) {
    throw clipboardError;
  }

  const textarea = documentObject.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.left = "0";
  textarea.style.top = "0";
  documentObject.body.append(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    if (!documentObject.execCommand("copy")) {
      throw clipboardError || new Error("Clipboard write failed.");
    }
  } finally {
    textarea.remove();
  }
}

export async function copyWalletConnectUri(appKit, {
  clipboardApi = globalThis.navigator?.clipboard,
  documentObject = globalThis.document,
} = {}) {
  const uri = appKit?.getWalletConnectUri?.().wcUri;
  if (typeof uri !== "string" || !uri.startsWith("wc:")) {
    throw new Error("Reown has not generated a wallet connection link.");
  }
  await writeClipboard(uri, { clipboardApi, documentObject });
  return uri;
}
