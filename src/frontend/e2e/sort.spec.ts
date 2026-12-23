import { test, expect } from "@playwright/test";
const url = "http://127.0.0.1:32890";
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
    await page.getByText("Vacation", { exact: true }).click({ timeout: 5000 });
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
      await page.keyboard.press("Control+z");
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
      await page.getByText("Vacation", { exact: true }).click();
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
