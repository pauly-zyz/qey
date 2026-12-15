import { expect, test } from "@playwright/test";

test("landing page explains QKEY honestly", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "QKEY — Quantum keys for AI agents.",
  );
  await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Why WOTS+?" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Honest limitations" })).toBeVisible();
  await expect(page.getByText(/Robinhood Chain itself, its sequencer/)).toBeVisible();
  await expect(page.getByText("agent.ts — @qey/sdk")).toBeVisible();
  // Never claims to be fully quantum-proof (the only mention is the explicit negation).
  const body = (await page.locator("body").innerText()).toLowerCase();
  expect(body).not.toMatch(/(?<!not ")100% quantum-proof(?!")/);
  expect(body).toContain('not "100% quantum-proof"');
});

test("landing page has no horizontal overflow", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("navigates to the dashboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Create a vault" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});

test("docs page covers quickstart, FAQ, recovery and security", async ({ page }) => {
  await page.goto("/docs");
  await expect(page.getByRole("heading", { level: 1, name: "Docs" })).toBeVisible();
  for (const name of [
    "Quickstart for owners",
    "Developers",
    "FAQ",
    "Recovery",
    "Security model",
    "Contracts",
  ]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }
  await page.getByText("Is QKEY quantum-proof?").click();
  await expect(page.getByText(/No, and no product on Robinhood Chain/)).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("navigation reaches the docs on every viewport", async ({ page, isMobile }) => {
  await page.goto("/");
  if (isMobile) await page.getByLabel("Menu").click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Docs" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Docs" })).toBeVisible();
});

test("unknown pages show a 404 with a way home", async ({ page }) => {
  await page.goto("/does-not-exist");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "QKEY — Quantum keys for AI agents.",
  );
});
