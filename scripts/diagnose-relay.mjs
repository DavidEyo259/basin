import { SignClient } from "@walletconnect/sign-client";

const projectId = "e91e29e5aeac7888a71f184e167291fd";
const t0 = Date.now();
const log = (...args) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...args);

try {
  const client = await SignClient.init({
    projectId,
    metadata: {
      name: "Basin diagnostic",
      description: "relay diagnostic",
      url: "https://basin.davidettobong.workers.dev",
      icons: [],
    },
    logger: "error",
  });
  log("sign client initialised");
  client.on("session_request", () => {});
  const { uri, approval } = await client.connect({
    requiredNamespaces: {
      eip155: {
        methods: ["eth_sendTransaction", "personal_sign"],
        chains: ["eip155:1"],
        events: ["chainChanged", "accountsChanged"],
      },
    },
  });
  log("URI RECEIVED:", uri ? uri.slice(0, 60) + "..." : uri);
  setTimeout(() => process.exit(0), 120000);
  await approval().catch((error) => log("approval failed:", error?.message));
} catch (error) {
  log("FAILED:", error?.message || error);
  process.exit(1);
}
