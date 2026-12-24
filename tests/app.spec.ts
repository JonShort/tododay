import { expect, test, type Page } from "@playwright/test";
import { installFakeBackend } from "./fakeBackend";

const seeds = ["a", "b", "c", "d"].map((id) => ({ id }));

const open = async (page: Page, ...args: [typeof seeds?, string[]?]) => {
  await installFakeBackend(page, args[0] ?? seeds, args[1]);
  await page.goto("/");
};

const todos = (page: Page) => page.locator(".todo__content");
const box = (page: Page, id: string) => page.locator(`input#${id}`);
const input = (page: Page) => page.getByPlaceholder("Enter your todo...");
const status = (page: Page) => page.locator(".sync-container");

const add = async (page: Page, content: string) => {
  await input(page).fill(content);
  await input(page).press("Enter");
};

const remove = async (page: Page, content: string) => {
  const row = page.locator(".todo", { hasText: content });
  await row.hover();
  await row.getByRole("button").click();
  await expect(row).toHaveCount(0);
};

test.describe("keyboard", () => {
  test("arrows move focus and wrap", async ({ page }) => {
    await open(page);
    await box(page, "a").focus();
    await page.keyboard.press("ArrowDown");
    await expect(box(page, "b")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(box(page, "d")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(box(page, "a")).toBeFocused();
  });

  test("alt + arrows reorder, wrap and keep focus", async ({ page }) => {
    await open(page);
    await box(page, "b").focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(todos(page)).toHaveText(["a", "c", "b", "d"]);
    await page.keyboard.press("Alt+ArrowDown");
    await expect(todos(page)).toHaveText(["a", "c", "d", "b"]);
    await page.keyboard.press("Alt+ArrowDown");
    await expect(todos(page)).toHaveText(["b", "a", "c", "d"]);
    await page.keyboard.press("Alt+ArrowUp");
    await expect(todos(page)).toHaveText(["a", "c", "d", "b"]);
    await expect(box(page, "b")).toBeFocused();
  });

  for (const removed of ["a", "c"]) {
    test(`arrows visit every row after deleting "${removed}"`, async ({
      page,
    }) => {
      const errors: Error[] = [];
      page.on("pageerror", (error) => errors.push(error));
      await open(page);
      await remove(page, removed);

      const left = ["a", "b", "c", "d"].filter((id) => id !== removed);
      await box(page, left[0]).focus();
      for (const id of [left[1], left[2], left[0]]) {
        await page.keyboard.press("ArrowDown");
        await expect(box(page, id)).toBeFocused();
      }
      for (const id of [left[2], left[1], left[0]]) {
        await page.keyboard.press("ArrowUp");
        await expect(box(page, id)).toBeFocused();
      }
      expect(errors).toEqual([]);
    });
  }

  test("alt + arrows reorder after a delete", async ({ page }) => {
    await open(page);
    await remove(page, "a");
    await box(page, "d").focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(todos(page)).toHaveText(["d", "b", "c"]);
    await page.keyboard.press("Alt+ArrowDown");
    await expect(todos(page)).toHaveText(["b", "d", "c"]);
    await page.keyboard.press("Alt+ArrowUp");
    await page.keyboard.press("Alt+ArrowUp");
    await expect(todos(page)).toHaveText(["b", "c", "d"]);
  });
});

test("dragging reorders, before and after a delete", async ({ page }) => {
  await open(page);
  const row = (id: string) => page.locator(".todo", { hasText: id });
  await row("d").dragTo(row("b"));
  await expect(todos(page)).toHaveText(["a", "d", "b", "c"]);
  await remove(page, "a");
  await row("d").dragTo(row("c"));
  await expect(todos(page)).toHaveText(["b", "c", "d"]);
  await row("d").dragTo(row("b"));
  await expect(todos(page)).toHaveText(["d", "b", "c"]);
});

test("undo puts a todo back where it was", async ({ page }) => {
  await open(page);
  await remove(page, "b");
  await page.keyboard.press("Control+z");
  await expect(todos(page)).toHaveText(["a", "b", "c", "d"]);
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test("the small print can be seen", async ({ page }) => {
      await open(page);
      await remove(page, "a");

      const contrast = (selector: string) =>
        page.locator(selector).evaluate((el) => {
          const parse = (color: string) => color.match(/[\d.]+/g)!.map(Number);
          const back = parse(
            getComputedStyle(document.documentElement).backgroundColor
          );
          const [r, g, b, alpha = 1] = parse(getComputedStyle(el).color);
          const front = [r, g, b].map((c, i) => c * alpha + back[i] * (1 - alpha));
          const luminance = (rgb: number[]) =>
            rgb
              .slice(0, 3)
              .map((c) => c / 255)
              .map((c) =>
                c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
              )
              .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
          const [hi, lo] = [luminance(front), luminance(back)].sort(
            (x, y) => y - x
          );
          return (hi + 0.05) / (lo + 0.05);
        });

      // WCAG AA in light mode. Dark mode is dimmer by design, for now.
      const least = colorScheme === "light" ? 4.5 : 2.5;
      expect(await contrast(".undo-message")).toBeGreaterThan(least);
      expect(await contrast(".syncer")).toBeGreaterThan(least);
    });
  });
}

test.describe("database errors", () => {
  for (const command of ["get_todos", "get_ordering"]) {
    test(`a failed ${command} is shown, and the order is left alone`, async ({
      page,
    }) => {
      await open(page, seeds, [command]);
      await expect(page.getByText("Error loading tododay")).toBeVisible();
      await expect(page.getByText("the database said no")).toBeVisible();
      expect(
        await page.evaluate(() => window.backend.calls.map((c) => c.command))
      ).not.toContain("set_ordering");
    });
  }

  test("a failed save is shown, and later saves don't hide it", async ({
    page,
  }) => {
    await open(page);
    await expect(status(page)).toContainText("last synced at");
    await page.evaluate(() => (window.backend.failing = ["add_todo"]));
    await add(page, "e");
    await expect(status(page)).toHaveText("some changes couldn't be saved");
    await page.evaluate(() => (window.backend.failing = []));
    await add(page, "f");
    await expect(todos(page)).toHaveText(["a", "b", "c", "d", "e", "f"]);
    await expect(status(page)).toHaveText("some changes couldn't be saved");
  });
});

test("a failed save of the order is forgotten once the order is saved", async ({
  page,
}) => {
  await open(page);
  await expect(status(page)).toContainText("last synced at");
  await page.evaluate(() => (window.backend.failing = ["set_ordering"]));
  await box(page, "b").focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(status(page)).toHaveText("some changes couldn't be saved");
  await page.evaluate(() => (window.backend.failing = []));
  await page.keyboard.press("Alt+ArrowDown");
  await expect(status(page)).toContainText("last synced at");
});

test.describe("when the day changes while the app is open", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 0, 31, 23, 50) });
    await open(page);
    await box(page, "b").check();
    await remove(page, "c");
    await expect(todos(page)).toHaveText(["a", "b", "d"]);
  });

  test("completed todos go, the rest stay, and typing is kept", async ({
    page,
  }) => {
    await input(page).fill("half a tho");
    await page.clock.runFor("05:00");
    await expect(todos(page)).toHaveText(["a", "b", "d"]);
    await page.clock.runFor("06:00");
    await expect(todos(page)).toHaveText(["a", "d"]);
    await expect(input(page)).toHaveValue("half a tho");
    await expect(input(page)).toBeFocused();
  });

  test("the order is kept", async ({ page }) => {
    await box(page, "d").focus();
    await page.keyboard.press("Alt+ArrowUp");
    await page.keyboard.press("Alt+ArrowUp");
    await expect(todos(page)).toHaveText(["d", "a", "b"]);
    await page.clock.runFor("11:00");
    await expect(todos(page)).toHaveText(["d", "a"]);
  });

  test("coming back to the window is enough", async ({ page }) => {
    // as after sleep: the clock has moved on but no timer has fired
    await page.clock.setSystemTime(new Date(2026, 1, 3, 9, 0));
    await expect(todos(page)).toHaveText(["a", "b", "d"]);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(todos(page)).toHaveText(["a", "d"]);
  });

  test("a todo added while the new day loads is kept", async ({ page }) => {
    await page.evaluate(() => (window.backend.holdLoads = true));
    await page.clock.runFor("11:00");
    await add(page, "e");
    await page.evaluate(() => (window.backend.holdLoads = false));
    await page.clock.runFor(1000);
    await expect(todos(page)).toHaveText(["a", "d", "e"]);
  });

  test("a todo added while the load waits for saves is kept", async ({
    page,
  }) => {
    // "e" keeps the load waiting, and "f" is added meanwhile. The load must
    // then wait for "f" too, even though it was added before the read began
    await page.evaluate(() => (window.backend.holdAdds = true));
    await add(page, "e");
    await page.clock.runFor("11:00");
    await page.evaluate(() => {
      const { invoke } = window.__TAURI_INTERNALS__;
      let adds = 0;
      window.__TAURI_INTERNALS__.invoke = (command, args) => {
        // hold "f" for longer than "e"
        if (command === "add_todo" && ++adds === 1) {
          return new Promise((r) => setTimeout(r, 5000)).then(() =>
            invoke(command, args)
          );
        }
        return invoke(command, args);
      };
    });
    await add(page, "f");
    await page.evaluate(() => (window.backend.holdAdds = false));
    await page.clock.runFor(10_000);
    await expect(todos(page)).toHaveText(["a", "d", "e", "f"]);
  });

  test("a failed load keeps the list, says so, and is retried", async ({
    page,
  }) => {
    await page.evaluate(() => (window.backend.failing = ["get_todos"]));
    await page.clock.runFor("11:00");
    await expect(todos(page)).toHaveText(["a", "b", "d"]);
    await expect(status(page)).toHaveText("couldn't load today's list");
    await page.evaluate(() => (window.backend.failing = []));
    await page.clock.runFor("01:00");
    await expect(todos(page)).toHaveText(["a", "d"]);
    await expect(status(page)).toContainText("last synced at");
  });

  test("a todo that couldn't be saved is not thrown away", async ({ page }) => {
    await page.evaluate(() => (window.backend.failing = ["add_todo"]));
    await add(page, "e");
    await page.clock.runFor("11:00");
    await expect(todos(page)).toHaveText(["a", "b", "d", "e"]);
  });
});
