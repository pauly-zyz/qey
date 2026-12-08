import { defineConfig, devices } from "@playwright/test";

/**
 * E2E tests. The web app is built in test mode (mock wallet connector) against a local anvil
 * node on port 8545 with the VaultFactory at the first deployment address of account #0.
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);
const FORK = !!process.env.E2E_FORK_URL;
export const E2E_FACTORY =
  process.env.E2E_FACTORY ?? (FORK ? "" : "0x5FbDB2315678afecb367f032d93F642f64180aa3");
if (FORK && !E2E_FACTORY) throw new Error("fork mode needs E2E_FACTORY (deployed VaultFactory)");

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "off",
    acceptDownloads: true,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /landing\.spec\.ts/ },
  ],
  webServer: {
    command: `pnpm exec next build && pnpm exec next start -p ${PORT} -H 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    env: {
      NEXT_DIST_DIR: FORK ? ".next-e2e-fork" : ".next-e2e",
      NEXT_PUBLIC_QKEY_E2E: "1",
      NEXT_PUBLIC_QKEY_SCRYPT_N: String(1 << 14),
      NEXT_PUBLIC_ELYSIUM_CHAIN_ID: FORK ? (process.env.E2E_FORK_CHAIN_ID ?? "99901") : "31337",
      NEXT_PUBLIC_ELYSIUM_RPC_URL: "http://127.0.0.1:8545",
      NEXT_PUBLIC_QKEY_FACTORY: E2E_FACTORY,
    },
  },
});
