import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const projectId = (
    process.env.VITE_REOWN_PROJECT_ID ||
    env.VITE_REOWN_PROJECT_ID ||
    "e91e29e5aeac7888a71f184e167291fd"
  ).trim();
  if (!/^[\da-f]{32}$/i.test(projectId.trim())) {
    throw new Error("VITE_REOWN_PROJECT_ID must be set to a valid 32-character Reown Project ID before building.");
  }

  return {
    server: {
      // Bind IPv4 explicitly so the dev server and Playwright's health check agree.
      host: "127.0.0.1",
      port: 4173,
    },
    preview: {
      host: "127.0.0.1",
      port: 4173,
    },
    define: {
      "import.meta.env.VITE_REOWN_PROJECT_ID": JSON.stringify(projectId),
    },
  };
});
