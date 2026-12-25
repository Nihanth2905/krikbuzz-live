import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { once } from "node:events";
process.env.PORT = "0";
const { server, stop } = await import("../server/main.ts");
if (!server.listening) await once(server, "listening");
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text());
  });
  await page.goto("http://localhost:" + server.address().port);
  await page
    .getByText("Connected", { exact: true })
    .waitFor({ timeout: 10000 });
  await page.locator(".ball").first().waitFor({ timeout: 10000 });
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    );
    console.log("Layout fits", width);
  }
  await page.getByText("Scorecard", { exact: true }).click();
  await page.locator("table").first().waitFor();
  await page.getByLabel("Switch theme").click();
  await page.getByText("Sign in", { exact: true }).click();
  await page.locator("input[type=email]").waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.goto("http://localhost:" + server.address().port + "/");
  await page.context().setOffline(true);
  await page.reload();
  await page.locator(".ball").first().waitFor({ timeout: 5000 });
  console.log("Offline snapshot passed");
  assert.deepEqual(errors, []);
  console.log("Browser smoke passed");
} finally {
  await browser.close();
  stop();
}
