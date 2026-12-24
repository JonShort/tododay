import { expect, test, type Page } from "@playwright/test";
import { installFakeBackend, type Seed } from "./fakeBackend";

const seeds: Seed[] = ["a", "b", "c", "d"].map((id) => ({ id }));

const open = async (page: Page, ...args: [Seed[]?, string[]?]) => {
  await installFakeBackend(page, args[0] ?? seeds, args[1]);
  await page.goto("/");
};

const todos = (page: Page) => page.locator(".todo__content");
const box = (page: Page, id: string) => page.locator(`input#${id}`);
const input = (page: Page) => page.getByPlaceholder("Add a todo");
const status = (page: Page) => page.locator(".syncer");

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

test("the undo button does the same, for the last delete first", async ({
  page,
}) => {
  await open(page);
  await remove(page, "b");
  await remove(page, "c");
  const undo = page.getByRole("button", { name: "Undo" });
  await undo.click();
  await expect(todos(page)).toHaveText(["a", "c", "d"]);
  await expect(undo).toHaveCount(0);
});

test("the Add button is only there when there is something to add", async ({
  page,
}) => {
  await open(page);
  const button = page.getByRole("button", { name: "Add", exact: true });
  await expect(button).toBeHidden();
  await input(page).fill("e");
  await button.click();
  await expect(todos(page)).toHaveText(["a", "b", "c", "d", "e"]);
  await expect(button).toBeHidden();
});

test("the page says when there is nothing left to do", async ({ page }) => {
  await open(page, [{ id: "a" }]);
  const done = page.getByText("That's everything for today!");
  await expect(done).toHaveCount(0);
  await box(page, "a").check();
  await expect(done).toBeVisible();
  await remove(page, "a");
  await expect(done).toHaveCount(0);
  await expect(page.getByText("Nothing for today yet.")).toBeVisible();
});

test("in a long list, the page scrolls to say that everything is done", async ({
  page,
}) => {
  const many = Array.from({ length: 30 }, (_, n) => ({
    id: `t${n}`,
    isComplete: n > 0,
  }));
  await open(page, many);
  await box(page, "t0").check();
  await expect(page.getByText("Tomorrow starts with a fresh page.")).toBeInViewport({ ratio: 1 });
});

test.describe("ruling out", () => {
  const long =
    "Write up Thursday's meeting notes and send them round to everyone who couldn't make it";
  const strokes = (page: Page, id: string) =>
    page.locator(".todo", { has: box(page, id) }).locator(".pen-text path");

  /** How far each stroke has got, from 0 to 1, with the pen stopped at `ms` */
  const drawnAt = (page: Page, id: string, ms: number) =>
    strokes(page, id).evaluateAll((paths, ms) => {
      return paths.map((path) => {
        for (const animation of path.getAnimations()) {
          animation.pause();
          animation.currentTime = ms;
        }
        const offset = parseFloat(getComputedStyle(path).strokeDashoffset);
        return Math.min(1, Math.max(0, 1 - offset));
      });
    }, ms);

  const animationCount = (page: Page) =>
    page.evaluate(() => document.getAnimations().length);

  test("a ticked todo is ruled out from left to right, a line at a time", async ({
    page,
  }) => {
    await open(page, [{ id: "a", content: long }]);
    await expect(strokes(page, "a")).toHaveCount(2);
    expect(await drawnAt(page, "a", 0)).toEqual([0, 0]);

    // each stroke starts at the left, so drawing it goes to the right
    const directions = await strokes(page, "a").evaluateAll((paths) =>
      (paths as SVGPathElement[]).map(
        (p) => p.getPointAtLength(p.getTotalLength()).x - p.getPointAtLength(0).x
      )
    );
    for (const x of directions) expect(x).toBeGreaterThan(100);

    await box(page, "a").check();
    const frames = [];
    for (let ms = 0; ms <= 1600; ms += 50) {
      frames.push(await drawnAt(page, "a", ms));
    }
    // the tick comes first
    expect(frames[3]).toEqual([0, 0]);
    expect(frames.some(([first, second]) => first > 0.2 && first < 0.8 && second === 0)).toBe(true);
    expect(frames.some(([first, second]) => first === 1 && second > 0.2 && second < 0.8)).toBe(true);
    expect(frames.at(-1)).toEqual([1, 1]);
  });

  test("unticking takes it away again", async ({ page }) => {
    await open(page);
    await box(page, "a").check();
    await expect.poll(() => animationCount(page)).toBe(0);
    expect(await drawnAt(page, "a", 0)).toEqual([1]);
    await box(page, "a").uncheck();
    await expect.poll(() => animationCount(page)).toBe(0);
    expect(await drawnAt(page, "a", 0)).toEqual([0]);
  });

  test("loading or moving a finished todo doesn't draw it again", async ({
    page,
  }) => {
    await open(page, [{ id: "a", isComplete: true }, ...seeds.slice(1)]);
    await expect(strokes(page, "a")).toHaveCount(1);
    expect(await animationCount(page)).toBe(0);
    expect(await drawnAt(page, "a", 0)).toEqual([1]);

    await box(page, "a").focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(todos(page)).toHaveText(["b", "a", "c", "d"]);
    expect(await animationCount(page)).toBe(0);
    expect(await drawnAt(page, "a", 0)).toEqual([1]);
  });

  test("the strokes follow the lines when the window changes size", async ({
    page,
  }) => {
    await open(page, [{ id: "a", content: long, isComplete: true }]);
    const counts = [];
    for (const width of [500, 320, 900]) {
      await page.setViewportSize({ width, height: 700 });
      const lines = await todos(page).evaluate(
        (el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)
      );
      await expect(strokes(page, "a")).toHaveCount(lines);
      counts.push(lines);
    }
    expect(counts[1]).toBeGreaterThan(counts[0]);
    expect(counts[2]).toBe(1);
  });

  test("the strokes fit the handwriting, even if its font loads late", async ({
    page,
  }) => {
    let sendFont = () => {};
    const isFontDue = new Promise<void>((resolve) => (sendFont = resolve));
    await page.route("**/*.woff2", async (route) => {
      await isFontDue;
      await route.continue();
    });
    // the page's load event waits for the font, so don't wait for that
    await installFakeBackend(page, [
      { id: "a", content: "Reply to Sam about the invoice today", isComplete: true },
    ]);
    await page.goto("/", { waitUntil: "commit" });

    const measure = () =>
      page.locator(".todo .pen-text").evaluate((el) => {
        const text = el.querySelector("span")!.getBoundingClientRect().width;
        const stroke = el.querySelector("path")!.getBBox().width;
        return { text, overshoot: Math.round(stroke - text) };
      });
    await expect(strokes(page, "a")).toHaveCount(1);
    // let the page settle, or its first look at the sizes could be after the font
    await page.evaluate(async () => {
      for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame);
    });
    await expect(page.locator(".syncer")).toHaveText("Saved");
    await page.waitForTimeout(300);
    const { text, overshoot } = await measure();
    sendFont();
    await expect
      .poll(async () => Math.abs((await measure()).text - text))
      .toBeGreaterThan(3);
    await expect.poll(async () => (await measure()).overshoot).toBe(overshoot);
  });

  test("with reduced motion it is simply ruled out", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    await box(page, "a").check();
    expect(await animationCount(page)).toBe(0);
    expect(await drawnAt(page, "a", 0)).toEqual([1]);
  });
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
            getComputedStyle(document.querySelector(".page")!).backgroundColor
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

      // WCAG AA
      expect(await contrast(".undo-message")).toBeGreaterThan(4.5);
      expect(await contrast(".syncer")).toBeGreaterThan(4.5);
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
    await expect(status(page)).toHaveText("Saved");
    await page.evaluate(() => (window.backend.failing = ["add_todo"]));
    await add(page, "e");
    await expect(status(page)).toHaveText("Some changes couldn't be saved");
    await page.evaluate(() => (window.backend.failing = []));
    await add(page, "f");
    await expect(todos(page)).toHaveText(["a", "b", "c", "d", "e", "f"]);
    await expect(status(page)).toHaveText("Some changes couldn't be saved");
  });
});

test("a failed save of the order is forgotten once the order is saved", async ({
  page,
}) => {
  await open(page);
  await expect(status(page)).toHaveText("Saved");
  await page.evaluate(() => (window.backend.failing = ["set_ordering"]));
  await box(page, "b").focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(status(page)).toHaveText("Some changes couldn't be saved");
  await page.evaluate(() => (window.backend.failing = []));
  await page.keyboard.press("Alt+ArrowDown");
  await expect(status(page)).toHaveText("Saved");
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

  test("yesterday's sheet is torn off to show the new date", async ({
    page,
  }) => {
    const date = page.getByRole("heading");
    const torn = page.locator(".torn");
    await expect(date).toHaveText("Saturday January 31");
    await page.clock.runFor("09:59");
    await expect(torn).toHaveCount(0);

    await page.clock.setSystemTime(new Date(2026, 1, 1, 9, 0));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(date).toHaveText("Sunday February 1");
    await expect(torn.locator(".page__date")).toHaveText("Saturday January 31");
    await expect(torn.locator(".pen-text")).toHaveText(["a", "b", "d"]);
    // "c" was deleted yesterday, and can't be brought back
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await page.clock.runFor(1000);
    await expect(torn).toHaveCount(0);
  });

  test("with reduced motion the new sheet is simply there", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.setSystemTime(new Date(2026, 1, 1, 9, 0));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByRole("heading")).toHaveText("Sunday February 1");
    await expect(page.locator(".torn")).toHaveCount(0);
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
    // still yesterday's list, so still yesterday's date
    await expect(page.getByRole("heading")).toHaveText("Saturday January 31");
    await expect(status(page)).toHaveText("Couldn't load today's list");
    await page.evaluate(() => (window.backend.failing = []));
    await page.clock.runFor("01:00");
    await expect(todos(page)).toHaveText(["a", "d"]);
    await expect(status(page)).toHaveText("Saved");
  });

  test("a todo that couldn't be saved is not thrown away", async ({ page }) => {
    await page.evaluate(() => (window.backend.failing = ["add_todo"]));
    await add(page, "e");
    await page.clock.runFor("11:00");
    await expect(todos(page)).toHaveText(["a", "b", "d", "e"]);
  });
});
