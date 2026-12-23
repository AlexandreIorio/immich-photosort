import { test, expect, type Page } from "@playwright/test";
const url = "http://127.0.0.1:" + (process.env.TEST_PORT || "32890");

async function login(page: Page, user: string) {
  await page.goto(url);
  await page.fill("input[type=email]", user + "@example.org");
  await page.fill("input[type=password]", "DisposableTest!2026");
  await page.locator("form button").click();
  await page.locator(".albums").waitFor();
  if (await page.getByRole("dialog").isVisible())
    await page.locator(".modal-action button").first().click();
}

test("an absent editor's decision waits for explicit action across tabs and albums", async ({
  browser,
}) => {
  test.setTimeout(65000);
  const ctx = await browser.newContext({ locale: "en-US" });
  const editor = await ctx.newPage();
  const peerContext = await browser.newContext({ locale: "en-US" });
  const peer = await peerContext.newPage();
  await login(editor, "paul");
  await login(peer, "julien");
  const observer = await peerContext.newPage();
  await observer.goto(url);
  const connected = observer.locator(".online-user");
  const paul = connected.filter({ hasText: "Paul" });
  await expect(connected).toHaveCount(2);
  await expect(paul.locator(".pending-stat")).toHaveText("0");
  for (const page of [editor, peer])
    await page.getByText("Family", { exact: true }).click();
  await editor.locator("main nav").nth(1).locator("button").first().click();
  await editor.locator(".tile").first().click();
  await editor.locator(".bad").click();
  await expect(editor.getByRole("status")).toBeVisible();
  await peer.locator("main nav").first().locator(".primary").click();
  await expect(paul.locator(".pending-stat")).toHaveText("1");
  const person = peer.locator(".person").filter({ hasText: "Paul" });
  await expect(person.locator(".online")).toBeVisible();
  await expect(person.locator(".countdown-label")).toHaveCount(0);
  const duplicate = await editor.context().newPage();
  await duplicate.goto(url);
  await duplicate.getByText("Family", { exact: true }).click();
  await expect(duplicate.locator(".tiles")).toBeVisible();
  await duplicate.close();
  await expect(person.locator(".online")).toBeVisible();
  await editor.locator("header button").last().click();
  await expect(editor.locator(".login")).toBeVisible();
  await expect(person.locator(".online")).toHaveCount(0);
  await expect(connected).toHaveCount(1);
  await expect(paul).toHaveCount(0);
  const clock = person.locator(".countdown-label");
  await expect(clock).toHaveText(/\d+ s/);
  const first = await clock.innerText();
  await expect(clock).not.toHaveText(first, { timeout: 2200 });
  await login(editor, "paul");
  await expect(paul.locator(".pending-stat")).toHaveText("1");
  await expect(editor.locator(".sand-count")).toHaveText("1");
  await editor.locator(".hourglass-album").click();
  await editor.locator(".pending-filters button").nth(1).click();
  await expect(editor.locator(".pending-photo")).toHaveCount(1);
  await editor.locator(".pending-filters button").last().click();
  await expect(editor.locator(".pending-photo")).toHaveCount(0);
  await expect(person).toContainText("Waiting for reconnection", {
    timeout: 35000,
  });
  await expect(clock).toHaveCount(0);
  await peer.locator(".summary nav button").first().click();
  await peer.locator("main nav").nth(1).locator("button").first().click();
  await expect(peer.locator(".tiles .hourglass")).toHaveCount(1);
  await expect(peer.locator(".sand-filter")).toContainText("Hourglasses 1");
  await peer.locator(".sand-filter").click();
  await expect(peer.locator(".tile")).toHaveCount(1);
  await peer.locator(".tile").click();
  await expect(peer.locator(".frame .hourglass")).toBeVisible();
  await peer.locator("main nav button").first().click();
  await expect(peer.locator(".sand-count")).toHaveText("1");
  await peer.locator(".hourglass-album").click();
  await peer.locator(".pending-filters button").last().click();
  await expect(peer.locator(".pending-photo")).toHaveCount(1);
  await editor.locator(".pending-filters button").nth(1).click();
  await editor.locator(".pending-photo").click();
  await expect(editor.locator(".stage img")).toBeVisible();
  await expect(peer.locator(".pending-photo")).toHaveCount(0);
  await peer.locator("main nav button").first().click();
  await expect(peer.locator(".sand-count")).toHaveText("0");
  await editor.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(editor.getByRole("status")).toBeVisible();
  await expect(paul.locator(".pending-stat")).toHaveText("0");
  await Promise.all([ctx.close(), peerContext.close()]);
});
