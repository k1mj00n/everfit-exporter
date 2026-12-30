import { discover } from "./directory.js";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { select, windows, extract } from "./core.js";
import { parseSet, grid } from "./display.js";
const a = { id: "sample01", name: "Sample One" },
  b = { id: "sample02", name: "Sample Two" };
test("explicit roster selection", () => {
  assert.deepEqual(select([a, b, a], [], true, 2), [a, b]);
  assert.deepEqual(select([a, b], ["sample one", a.id]), [a]);
  assert.throws(() => select([a, b], [], true, 3));
  assert.throws(() => select([a, { ...b, name: a.name }], [a.name]));
  assert.throws(() => select([a], ["Sample"]));
  assert.throws(() => select([a]));
});
test("inclusive calendar boundaries and guards", () => {
  assert.deepEqual(windows("2026-01-01", "2026-01-26"), [
    "2025-12-29",
    "2026-01-26",
  ]);
  assert.throws(() => windows("2026-02-29", "2026-03-01"));
  assert.throws(() => grid({ history: true, overflow: true }));
  assert.equal(grid({ history: true, start: "02/02/2026", cells: [] }), null);
});
test("preserve actuals and flag uncertain sets", () => {
  assert.equal(parseSet("10.5 lb × 8", false, 1, "Press").repetitions, 8);
  assert.equal(
    parseSet("10 kg x 8", false, 1, "Assisted Dip").load_review,
    "possible_assistance",
  );
  assert.equal(parseSet("10", true).actual_raw, null);
  assert.equal(parseSet("1 min").duration_seconds, 60);
  assert.equal(parseSet("tempo 2-1").parse_status, "review");
});
test(
  "offline browser, interrupted capture, missed assignment, resume and deduplication",
  { skip: !process.env.TEST_BROWSER },
  async (t) => {
    const browser = await chromium.launch({
      channel:
        process.env.TEST_BROWSER === "bundled"
          ? undefined
          : process.env.TEST_BROWSER,
    });
    t.after(() => browser.close());
    const dir = mkdtempSync(join(tmpdir(), "export-test-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, "test.json");
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(2000);
    let broken = true;
    await page.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html",
        body:
          '<button class="button-history active">History</button><div class="calendar-nav"><input class="form-control" value="02/02/2026"></div>' +
          Array.from(
            { length: 28 },
            (_, i) =>
              '<div class="calendar-cell">' +
              (i + 2 === 29 ? 1 : i + 2) +
              (i < 4
                ? '<div class="workout-cell-title tracked-workout" data-for="workout-title-w' +
                  i +
                  '" onclick="show(' +
                  i +
                  ')">Example</div>' +
                  (i === 1 ? "Missed" : "")
                : "") +
              "</div>",
          ).join("") +
          '<script>function show(i){history.pushState({}, "",location.pathname+"/w"+i+"/history");document.body.insertAdjacentHTML("beforeend",' +
          JSON.stringify(
            '<div class="workout-history-modal">1/1 exercises tracked<div>Workout Details</div><div class="set-history__item"><div class="exercise-name">Press</div><ul><li><input value=""><span class="track-value">20 kg x 8</span></li></ul></div>' +
              (broken
                ? ""
                : '<button class="close-button" onclick="history.back();this.parentNode.remove()">Close</button>') +
              "</div>",
          ) +
          ")}</script>",
      }),
    );
    await page.setContent(
      '<a href="https://example.org/home/client/sample01">Ignore</a>',
    );
    assert.deepEqual(await discover(page), []);
    const run = () => extract(page, a, "2026-02-02", "2026-02-04", file, 10);
    await assert.rejects(run(), /close-button/);
    assert.equal(JSON.parse(readFileSync(file)).workouts.length, 1);
    broken = false;
    const data = await run();
    assert.deepEqual(data.counts, {
      workouts: 2,
      exercises: 2,
      sets: 2,
      excluded: 1,
      review: 0,
    });
    assert.equal(data.workouts[0].exercises[0].sets[0].weight_value, 20);
    assert.deepEqual(await run(), data);
    await page.setContent(
      '<a href="/home/client/sample01">Sample One</a><a href="/home/client/sample02">Sample Two</a>',
    );
    assert.deepEqual(await discover(page), [a, b]);
  },
);
