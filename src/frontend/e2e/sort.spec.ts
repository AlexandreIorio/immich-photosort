import { test, expect } from "@playwright/test";
const url = "http://127.0.0.1:" + (process.env.TEST_PORT || "32890");
async function skipPrompt(page: import("@playwright/test").Page) {
  await page.locator(".albums").waitFor();
  const modal = page.getByRole("dialog");
  if (await modal.isVisible()) await modal.locator("button").first().click();
}
test("shared album and read-only access", async ({ browser }) => {
  for (const name of ["lea", "marie"]) {
    const page = await browser.newPage({
      locale: "fr-FR",
      viewport: { width: 390, height: 840 },
    });
    page.on("pageerror", (err) => console.log(err.message.slice(0, 300)));
    page.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 240));
    });
    page.on("response", (r) => {
      if (r.status() >= 400) console.log(r.url(), r.status());
    });
    await page.goto(url);
    await page
      .locator("input[type=email]")
      .fill(name + "@example.org", { timeout: 5000 });
    await page.locator("input[type=password]").fill("DisposableTest!2026");
    await page.locator("form button").click();
    await skipPrompt(page);
    await page.getByText("Vacation", { exact: true }).click({ timeout: 5000 });
    await page.locator(".mode button").first().click();
    await expect(page.locator(".stage img")).toBeVisible();
    const keep = page.locator(".good");
    if (name === "lea") await expect(keep).toBeDisabled();
    else {
      const count = await page
        .locator("main nav")
        .nth(1)
        .locator("button")
        .first()
        .innerText()
        .then((s) => s.split(" ").pop());
      await keep.click();
      await expect(page.getByRole("status")).toContainText("enregistrée");
      await page.locator("main nav").nth(1).getByRole("button").first().click();
      await page.locator(".mode button").first().click();
      await expect(page.locator(".indicator-item.badge-success")).toHaveCount(
        1,
      );
      await page.locator(".mode button").last().click();
      await expect(page.locator(".indicator-item")).toHaveCount(0);
      await expect(page.locator("main nav").nth(1)).toContainText(
        "À trier " + count,
      );
    }
    await page.close();
  }
});
test("two devices reserve different photos and see the same decision", async ({
  browser,
}) => {
  const pages = await Promise.all(
    ["julien", "paul"].map(async (name) => {
      const page = await browser.newPage({ locale: "en-US" });
      await page.goto(url);
      await page.locator("input[type=email]").fill(name + "@example.org");
      await page.locator("input[type=password]").fill("DisposableTest!2026");
      await page.locator("form button").click();
      await skipPrompt(page);
      await page.getByText("Vacation", { exact: true }).click();
      await page.locator(".mode button").first().click();
      await expect(page.locator(".stage img")).toBeVisible();
      return page;
    }),
  );
  const ids = () =>
    Promise.all(pages.map((p) => p.locator(".stage img").getAttribute("src")));
  await expect.poll(async () => new Set(await ids()).size).toBe(2);
  const [a, b] = pages;
  await a.locator(".good").click();
  await expect(b.locator("main nav").nth(1)).toContainText("Keep 1", {
    timeout: 4000,
  });
  await a.keyboard.press("Control+z");
  await expect(b.locator("main nav").nth(1)).toContainText("Keep 0", {
    timeout: 4000,
  });
  await Promise.all(pages.map((p) => p.close()));
});
test("date preference, mosaic and separate log", async ({ browser }) => {
  const page = await browser.newPage({
    locale: "fr-CH",
    viewport: { width: 390, height: 840 },
  });
  await page.goto(url);
  await page.fill("input[type=email]", "lea@example.org");
  await page.fill("input[type=password]", "DisposableTest!2026");
  await page.locator("form button").click();
  await skipPrompt(page);
  await page.getByText("Réglages", { exact: true }).click();
  const saved = page.waitForResponse((r) => r.url().endsWith("/preferences"));
  await page.locator(".date-format").selectOption("sv-SE");
  await saved;
  await page.reload();
  await expect(page.locator(".albums")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByText("Vacation", { exact: true }).click();
  await expect(page.locator(".tiles")).toBeVisible();
  await page.locator(".tile").first().click();
  await expect(page.locator(".decision")).toHaveText("Non traité");
  await expect(page.locator("time")).toContainText("2026-01-02");
  await page.getByRole("button", { name: "Journal du traitement" }).click();
  await expect(page.locator(".log")).toBeVisible();
  await page.close();
});
