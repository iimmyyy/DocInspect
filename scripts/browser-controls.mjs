// Keep automation explicit about the advanced interface and modal controls.
export async function enableTechnical(context) {
  await context.addInitScript(() =>
    localStorage.setItem(
      "docinspect-interface",
      JSON.stringify({ technical: true }),
    ),
  );
}
export async function configure(page, action) {
  if (!(await page.getByRole("dialog").isVisible()))
    await page.getByRole("button", { name: "ตั้งค่า", exact: true }).click();
  try {
    await action();
  } finally {
    if (await page.getByRole("dialog").isVisible())
      await page
        .getByRole("button", { name: "ปิดการตั้งค่า", exact: true })
        .click();
  }
}
