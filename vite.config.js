import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const { VITE_REOWN_PROJECT_ID: projectId = "" } = loadEnv(mode, process.cwd(), "VITE_");
  if (!/^[\da-f]{32}$/i.test(projectId.trim())) {
    throw new Error("VITE_REOWN_PROJECT_ID must be set to a valid 32-character Reown Project ID before building.");
  }

  return {};
});
