import { test, expect } from "@playwright/test";

// Opt in only for the isolated stack seeded by tests/seed.py.
test("delegate, confirm a single rejection and restore it through Immich", async ({
  page,
  request,
}) => {
  test.skip(
    process.env.TEST_TRASH !== "yes",
    "Requires a fresh disposable database",
  );
  const immich =
    "http://127.0.0.1:" + (process.env.TEST_IMMICH_PORT || "32883") + "/api/";
  const url = "http://127.0.0.1:" + (process.env.TEST_PORT || "32890");
  const credentials = {
    email: "julien@example.org",
    password: "DisposableTest!2026",
  };
  const auth = await (
    await request.post(immich + "auth/login", { data: credentials })
  ).json();
  const headers = { Authorization: "Bearer " + auth.accessToken };
  await page.goto(url);
  await page.fill("input[type=email]", credentials.email);
  await page.fill("input[type=password]", credentials.password);
  await page.locator("form button").click();
  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await expect(modal.locator("button.primary")).toBeDisabled();
  await modal.getByRole("checkbox").check();
  await modal.locator("button.primary").click();
  await expect(modal).toHaveCount(0);
  const me = await (await page.request.get(url + "/api/me")).json();
  expect(me.user).toBe(auth.userId);
  expect(me.key.permissions).toBe("asset.delete");
  try {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const card = page.locator(".key-card");
    await expect(card).toContainText(me.key.name);
    await expect(card).toContainText("Generated key");
    await expect(card).toContainText("asset.delete");
    await expect(card.locator("input")).toHaveCount(0);
    await card.getByRole("button", { name: "Revoke" }).focus();
    await expect(page.getByRole("tooltip")).toContainText("every app");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 820 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBe(390);
    await page.locator(".settings-stack .help-dot").first().click();
    await expect(page.getByRole("tooltip")).toContainText("owner");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("button", { name: "Albums", exact: true }).click();
    await page.getByText("Private", { exact: true }).click();
    await page.locator(".tile").first().click();
    const id = (await page.locator(".stage img").getAttribute("src"))!.split(
      "/",
    )[3];
    const read = async () =>
      (await request.get(immich + "assets/" + id, { headers })).json();
    const asset = await read();
    expect(asset.ownerId).toBe(auth.userId);
    expect(asset.originalFileName).toBe("gold.jpg");
    await page.locator(".bad").click();
    await expect(page.getByRole("status")).toBeVisible();
    await page.locator("main nav").first().locator(".primary").click();
    await expect(
      page.locator(".metrics [data-state=reject] strong"),
    ).toHaveText("1");
    expect((await read()).isTrashed).toBe(false);
    page.once("dialog", (d) => d.accept());
    await page.locator(".summary .primary").click();
    await expect.poll(async () => (await read()).isTrashed).toBe(true);
    try {
      await expect(page.locator(".totals b").last()).toHaveText("1", {
        timeout: 10000,
      });
    } finally {
      expect(
        (
          await request.post(immich + "trash/restore/assets", {
            headers,
            data: { ids: [id] },
          })
        ).ok(),
      ).toBe(true);
    }
    expect((await read()).isTrashed).toBe(false);
    await page.locator("main nav button").first().click();
    await expect(page.locator(".online-user .pending-stat")).toHaveText("0");
    await expect(page.locator(".online-user .confirmed-stat")).toHaveText("1");
  } finally {
    expect(
      (
        await page.request.post(url + "/api/key/revoke", {
          headers: { Origin: url },
          data: { consent: true },
        })
      ).ok(),
    ).toBe(true);
  }
});
