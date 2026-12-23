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
    const cover = page.locator(".album-wrap .album").first();
    await expect
      .poll(() => cover.evaluate((el) => el.scrollHeight <= el.clientHeight))
      .toBe(true);
    await expect(cover.locator("h2")).toBeVisible();
    await expect(cover.locator("small")).toBeVisible();
    await expect(cover.locator("progress")).toBeVisible();
    const info = page.getByRole("button", { name: "Détails · Vacation" });
    await expect(info).toHaveText("!");
    await info.click();
    const details = page.getByRole("dialog");
    await expect(details.locator("li")).toHaveCount(4);
    for (const [user, role] of [
      ["Julien", "Propriétaire"],
      ["Marie", "Éditeur"],
      ["Paul", "Éditeur"],
      ["Lea", "Lecteur"],
    ]) {
      await expect(
        details.locator("li").filter({ hasText: user }),
      ).toContainText(role);
    }
    await details.locator(".modal-action button").click();
    await expect(details).toHaveCount(0);
    await page.getByText("Vacation", { exact: true }).click({ timeout: 5000 });
    await expect(page.locator(".album-head h1")).toHaveText("Vacation");
    await expect(page.locator(".sort-tools")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await expect(
      page.locator("main nav").nth(1).locator(".primary"),
    ).toContainText("Toutes");
    await page.locator(".switch-view").click();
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
      await page.locator(".switch-view").click();
      await expect(page.locator(".indicator-item.badge-success")).toHaveCount(
        1,
      );
      await page.getByLabel("Afficher les détails").check();
      await expect(page.locator(".caption").first()).toContainText("Marie");
      await page.locator(".mode button").last().click();
      await expect(page.locator(".indicator-item")).toHaveCount(0);
      await expect(page.locator(".caption").first()).not.toContainText("Marie");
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
      await expect(
        page.locator("main nav").nth(1).locator(".primary"),
      ).toContainText("All");
      await page.getByRole("button", { name: /^Unsorted/ }).click();
      await page.locator(".switch-view").click();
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

test("grid range selection, metadata and two-axis linked comparison", async ({
  page,
}) => {
  await page.goto(url);
  await page.fill("input[type=email]", "paul@example.org");
  await page.fill("input[type=password]", "DisposableTest!2026");
  await page.locator("form button").click();
  await skipPrompt(page);
  await page.getByText("Vacation", { exact: true }).click();
  await expect(page.locator(".tiles input[type=checkbox]")).toHaveCount(0);
  await page.getByLabel("Show details").check();
  const tiles = page.locator(".tile");
  await expect(page.locator(".caption").first()).toContainText("Julien");
  await expect(page.locator(".caption").first()).not.toContainText(
    "Decision by",
  );
  await tiles.first().click({ modifiers: ["Control"] });
  await tiles.nth(3).click({ modifiers: ["Shift"] });
  await expect(page.locator(".tile[aria-pressed='true']")).toHaveCount(4);
  await tiles.nth(2).click({ modifiers: ["Control"] });
  await tiles.nth(3).click({ modifiers: ["Control"] });
  await expect(page.locator(".tile[aria-pressed='true']")).toHaveCount(2);
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page.getByRole("button", { name: "Details" }).first().click();
  const panel = page.locator(".photo-details");
  await expect(panel).toContainText("gold.jpg");
  await expect(panel).toContainText("Lock status");
  await expect(panel).toContainText("Locked");
  await expect(page.locator(".compare .lock")).toHaveCount(2);
  await expect(page.locator(".compare input[type=checkbox]")).toHaveCount(0);
  const lock = page.locator(".compare .lock").first();
  await lock.hover();
  const reason = await panel
    .getByText("Locked", { exact: true })
    .locator("..")
    .innerText();
  await expect(page.getByRole("tooltip")).toHaveText(
    reason.replace("Locked · ", ""),
  );
  await expect(lock).toHaveCSS("cursor", "pointer");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(panel).toContainText("Vacation");
  await expect(panel).not.toContainText("Private");
  await page.getByLabel("Sync zoom and pan").check();
  const panes = page.locator(".compare .zoom");
  await panes.first().click();
  await expect(page.locator(".compare .large")).toHaveCount(2);
  const box = (await panes.first().boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 180);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 100, { steps: 6 });
  await page.mouse.up();
  const offset = (i: number) =>
    panes.nth(i).evaluate((el) => [el.scrollLeft, el.scrollTop]);
  await expect.poll(() => offset(1)).toEqual([110, 80]);
  await panes.last().evaluate((el) => el.scrollTo(72, 122));
  await expect.poll(() => offset(0)).toEqual([72, 122]);
  await page.getByLabel("Sync zoom and pan").uncheck();
  await panes.last().evaluate((el) => el.scrollTo(10, 20));
  await expect.poll(() => offset(1)).toEqual([10, 20]);
  expect(await offset(0)).toEqual([72, 122]);
});

test("long press enters selection without opening the detail view", async ({
  browser,
}) => {
  const page = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  await page.goto(url);
  await page.fill("input[type=email]", "lea@example.org");
  await page.fill("input[type=password]", "DisposableTest!2026");
  await page.locator("form button").click();
  await skipPrompt(page);
  await page.getByText("Vacation", { exact: true }).click();
  const tiles = page.locator(".tile");
  const box = (await tiles.first().boundingBox())!;
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: box.x + 60, y: box.y + 60 }],
  });
  await expect(page.locator(".tile[aria-pressed='true']")).toHaveCount(1);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await tiles.nth(1).tap();
  await expect(page.locator(".tile[aria-pressed='true']")).toHaveCount(2);
  await page.close();
});

test("application name and installed icons", async ({ page }) => {
  await page.goto(url);
  await expect(page).toHaveTitle("immish-photosort");
  await expect(page.locator(".login h1")).toHaveText("immish-photosort");
  await expect(page.locator(".brand img")).toHaveJSProperty(
    "naturalWidth",
    192,
  );
  const manifest = await (
    await page.request.get(url + "/manifest.webmanifest")
  ).json();
  expect(manifest.name).toBe("immish-photosort");
  for (const icon of manifest.icons)
    expect((await page.request.get(url + icon.src)).ok()).toBeTruthy();
});
