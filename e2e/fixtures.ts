import { test as base, expect, type Page } from "@playwright/test";
export const test = base.extend({
  page: async ({ page }, provide) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        "docinspect-interface",
        JSON.stringify({ technical: true }),
      ),
    );
    await provide(page);
  },
});
export { expect, type Page };
export async function openSettings(page: Page) {
  if (!(await page.getByRole("dialog").isVisible()))
    await page.getByRole("button", { name: "ตั้งค่า", exact: true }).click();
}
export async function closeSettings(page: Page) {
  if (await page.getByRole("dialog").isVisible())
    await page
      .getByRole("button", { name: "ปิดการตั้งค่า", exact: true })
      .click();
}
export async function configure(page: Page, action: () => Promise<unknown>) {
  await openSettings(page);
  try {
    await action();
  } finally {
    await closeSettings(page);
  }
}
