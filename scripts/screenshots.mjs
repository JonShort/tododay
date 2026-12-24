// Takes the README's screenshots, of the real frontend with made-up todos.
// Run `npm run screenshots` after changing how the app looks.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { webkit } from "@playwright/test";
import { build, preview } from "vite";

import { installFakeBackend } from "../tests/fakeBackend.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), "tododay-screenshots-"));
const VIEWPORT = { width: 500, height: 640 };

const TODOS = [
  { id: "plants", content: "Water the plants", isComplete: true },
  { id: "dentist", content: "Book the dentist", isComplete: true },
  {
    id: "notes",
    content: "Write up the meeting notes and send them round to everyone",
  },
  { id: "bread", content: "Pick up bread and milk" },
  { id: "tap", content: "Fix the dripping tap" },
];

const settings = {
  root,
  logLevel: "warn",
  build: { emptyOutDir: true, outDir },
};
await build(settings);
const server = await preview({ ...settings, preview: { port: 0 } });
const browser = await webkit.launch();

const open = async (colorScheme) => {
  const page = await browser.newPage({
    colorScheme,
    deviceScaleFactor: 2,
    locale: "en-GB",
    viewport: VIEWPORT,
  });
  await page.clock.install({ time: new Date(2026, 5, 11, 9, 0) });
  await installFakeBackend(page, TODOS);
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator("#tap").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.clock.runFor(500);
  return page;
};

/** Stops whatever is moving part of the way through, from 0 to 1 */
const pauseAt = (page, progress) =>
  page.evaluate((progress) => {
    const animations = document.getAnimations();
    const end = Math.max(
      ...animations.map((a) => a.effect.getComputedTiming().endTime),
    );
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = end * progress;
    }
  }, progress);

/** JPEG, because the paper's grain makes a PNG five times the size */
const save = (page, name) =>
  page.screenshot({
    path: join(root, "assets", `screenshot-${name}.jpg`),
    quality: 85,
    type: "jpeg",
  });

try {
  const light = await open("light");
  await light.locator("#notes").check();
  await pauseAt(light, 0.67);
  await save(light, "ticking");

  const dark = await open("dark");
  await save(dark, "dark");

  const nextDay = await open("light");
  await nextDay.clock.setSystemTime(new Date(2026, 5, 12, 8, 0));
  await nextDay.evaluate(() => window.dispatchEvent(new Event("focus")));
  await nextDay.locator(".torn").waitFor();
  await pauseAt(nextDay, 0.55);
  await save(nextDay, "new-day");
} finally {
  await browser.close();
  await server.close();
  rmSync(outDir, { recursive: true });
}
