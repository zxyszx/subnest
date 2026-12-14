import { expect, type Locator } from "@playwright/test";

export async function checkEditorLayout(dialog: Locator, name: string) {
  const page = dialog.page();
  const initial = page.viewportSize()!;
  for (const [width, height] of [[320, 568], [390, 440], [740, 375], [1280, 900]] as const) {
    await page.setViewportSize({ width, height });
    const submit = dialog.locator("button[type=submit]").last();
    await expect(submit).toBeInViewport({ ratio: 0.99 });
    if (await submit.isEnabled()) await submit.click({ trial: true });
    await page.screenshot({ path: `artifacts/mobile-list-audit/${name}-${width}.png`, animations: "disabled", scale: "css" });
    const clipped = await dialog.locator('[role="tab"] > span, [role="combobox"]').evaluateAll(elements =>
      elements.filter(el => el.clientWidth && (el.scrollWidth > el.clientWidth + 1 ||
        el.getBoundingClientRect().right > window.innerWidth)).map(el => el.id || el.textContent));
    expect.soft(clipped, `${name} at ${width}px`).toEqual([]);
    await expect.soft(dialog.evaluate(el => el.scrollWidth - el.clientWidth), name).resolves.toBeLessThanOrEqual(1);
  }
  await page.setViewportSize(initial);
}
