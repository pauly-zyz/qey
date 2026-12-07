import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { formatEther, getAddress, parseEther, type Address } from "viem";
import { devAccount, publicClient, wallet } from "./chain";

const OWNER_PASS = "owner passphrase for e2e 1";
const AGENT_PASS = "agent passphrase for e2e 2";
const recipient = devAccount(5).address;

async function download(page: Page, testId: string) {
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByTestId(testId).click()]);
  const path = await d.path();
  return { path, json: JSON.parse(readFileSync(path, "utf8")) };
}

test("create a vault with mandatory backup, then manage it as owner", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByTestId("connect").click();
  await expect(page.getByTestId("connected-address")).toBeVisible();

  await page.getByTestId("owner-pass").fill(OWNER_PASS);
  await page.getByTestId("owner-pass2").fill(OWNER_PASS);
  await page.getByTestId("agent-pass").fill(AGENT_PASS);
  await page.getByTestId("agent-pass2").fill(AGENT_PASS);
  await page.getByTestId("allow-target-0").fill(recipient);
  await page.getByTestId("generate").click();

  // Create is blocked until the owner backup is downloaded AND confirmed.
  await expect(page.getByTestId("download-owner")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("create")).toBeDisabled();
  await expect(page.getByTestId("backup-confirm")).toBeDisabled();
  const owner = await download(page, "download-owner");
  expect(owner.json.kind).toBe("owner");
  expect(JSON.stringify(owner.json)).not.toContain(OWNER_PASS);
  await expect(page.getByTestId("create")).toBeDisabled();
  await page.getByTestId("backup-confirm").check();
  await page.getByTestId("create").click();

  await expect(page.getByTestId("vault-created")).toBeVisible({ timeout: 60_000 });
  const agent = await download(page, "download-agent");
  expect(agent.json.kind).toBe("agent");
  const vault = getAddress(agent.json.vault) as Address;
  expect(getAddress(owner.json.vault)).toBe(vault);

  // Fund the vault from another account.
  const h = await wallet(1).sendTransaction({ to: vault, value: parseEther("3") });
  await publicClient.waitForTransactionReceipt({ hash: h });

  await page.goto(`/dashboard?vault=${vault}`);
  const connect = page.getByTestId("connect");
  if (await connect.isVisible()) await connect.click();
  await expect(page.getByTestId("connected-address")).toBeVisible();
  const status = page.getByTestId("vault-status");
  await expect(status).toContainText("3 HYPE");
  await expect(status).toContainText("128 / 128");
  await expect(status).toContainText("32 / 32");

  // Unlock the owner key file from the downloaded backup.
  await page.getByTestId("owner-file").setInputFiles(owner.path);
  await page.getByTestId("unlock-pass").fill(OWNER_PASS);
  await page.getByTestId("unlock").click();
  await expect(page.getByText(/Owner key file unlocked/)).toBeVisible({ timeout: 30_000 });

  // Withdraw 1 HYPE to account #8 (signed with a one-time owner key, gas paid by the wallet).
  const to = devAccount(8).address;
  const before = await publicClient.getBalance({ address: to });
  await page.getByTestId("wd-to").fill(to);
  await page.getByTestId("wd-amount").fill("1");
  await page.getByTestId("withdraw").click();
  await expect(page.getByText("Withdraw: done")).toBeVisible({ timeout: 30_000 });
  const after = await publicClient.getBalance({ address: to });
  expect(formatEther(after - before)).toBe("1");
  await expect(status).toContainText("31 / 32");
  await expect(page.getByTestId("history")).toContainText("Withdrawn");
});

test("rejects mismatched passphrases before generating keys", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByTestId("connect").click();
  await page.getByTestId("owner-pass").fill(OWNER_PASS);
  await page.getByTestId("owner-pass2").fill(OWNER_PASS + "x");
  await page.getByTestId("generate").click();
  await expect(page.getByText("Owner passphrases do not match.")).toBeVisible();
});
