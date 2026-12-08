import { expect, type Page } from "@playwright/test";

/** Follow the grouped sidebar flow, keeping the navigation open while selecting a child. */
export async function openAdminOperations(page: Page, section: "API Partners" | "Cars & Trips") {
  const navigation = page.getByRole("navigation", { name: "Admin navigation" });
  await expect(navigation).toBeVisible();
  const expand = page.getByRole("button", { name: "Expand navigation", exact: true });
  if (await expand.isVisible()) await expand.click();
  const target = navigation.getByRole("button", { name: section, exact: true });
  if (!(await target.isVisible())) {
    await navigation.getByRole("button", { name: "Operations & Partners", exact: true }).click();
  }
  await target.click();
}
