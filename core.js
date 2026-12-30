import { shift, normalize, calendarDOM, grid, modalDOM } from "./display.js";
import { writeFileSync, renameSync, readFileSync, existsSync } from "node:fs";

export const origin = "https://app.everfit.io";
export function select(rows, names = [], all = false, expected) {
  const clients = new Map();
  for (const { id, name } of rows) {
    if (
      !/^[a-z0-9]{6,64}$/i.test(id) ||
      typeof id !== "string" ||
      typeof name !== "string" ||
      !name.trim()
    )
      throw Error("Invalid roster entry");
    if (clients.has(id) && clients.get(id).name !== name.trim())
      throw Error("Conflicting profile labels. Use a verified roster.");
    clients.set(id, { id, name: name.trim() });
  }
  const list = [...clients.values()];
  if (!list.length)
    throw Error("No client links found. Open the directory or use --roster.");
  if (all === !!names.length)
    throw Error("Choose --all or one or more --client values");
  if (expected != null && Number(expected) !== list.length)
    throw Error("Roster count mismatch. Check pagination and filters.");
  if (all) return list;
  const selected = new Map();
  for (const query of names) {
    const matches = list.filter(
      (c) =>
        c.id === query || c.name.toLowerCase() === query.trim().toLowerCase(),
    );
    if (matches.length !== 1)
      throw Error(
        "Missing or ambiguous client. Check --list and use the exact ID.",
      );
    selected.set(matches[0].id, matches[0]);
  }
  return [...selected.values()];
}
export function windows(from, to) {
  for (const d of [from, to])
    if (!/^\d{4}-\d\d-\d\d$/.test(d) || shift(d, 0) !== d)
      throw Error("Use valid YYYY-MM-DD dates");
  if (from > to) throw Error("Start must precede end");
  const starts = [];
  for (
    let d = shift(from, -((new Date(from).getUTCDay() + 6) % 7));
    d <= to;
    d = shift(d, 28)
  )
    starts.push(d);
  return starts;
}
export function save(file, data) {
  writeFileSync(file + ".tmp", JSON.stringify(data, null, 2) + "\n", {
    mode: 0o600,
    flush: true,
  });
  renameSync(file + ".tmp", file);
}
export function totals(state) {
  const ex = state.workouts.flatMap((w) => w.exercises);
  const recorded = (e) => e.sets.filter((s) => s.status === "recorded").length;
  return {
    workouts: state.workouts.length,
    exercises: ex.filter(recorded).length,
    sets: ex.reduce((sum, e) => sum + recorded(e), 0),
    excluded: state.excluded.length,
    review:
      state.workouts.filter((w) => w.warnings.length).length +
      state.excluded.filter((e) => e.reason === "unknown").length,
  };
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function stable(read, delay) {
  let last, since;
  for (let end = Date.now() + 30000; Date.now() < end; ) {
    const data = await read(),
      key = JSON.stringify(data);
    if (!data || key !== last) {
      since = Date.now();
      last = key;
    } else if (Date.now() - since >= delay) return data;
    await pause(200);
  }
  throw Error(
    "Unstable or unexpected history view. Check sign-in, language and calendar layout.",
  );
}
export async function extract(page, client, from, to, file, delay = 1800) {
  const starts = windows(from, to),
    id = client.id,
    base = origin + "/home/client/" + id + "/calendar";
  const state = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : {
        schema: 1,
        client,
        from,
        to,
        done: [],
        workouts: [],
        excluded: [],
        status: "partial",
      };
  if (
    state.schema !== 1 ||
    state.client.id !== id ||
    state.client.name !== client.name ||
    state.from !== from ||
    state.to !== to
  )
    throw Error("Checkpoint mismatch");
  if (state.status === "scanned") return state;
  const here = (path) => page.url().split(/[?#]/)[0] === path;
  const readGrid = (start) =>
    stable(async () => {
      if (!here(base)) return null;
      const g = grid(await page.evaluate(calendarDOM));
      return g?.start === start ? g : null;
    }, delay);
  for (const start of starts) {
    if (state.done.includes(start)) continue;
    save(file, state);
    await page.goto(
      base + "?tab=assignment&date=" + start + "&calendarWeekView=4",
      { waitUntil: "domcontentloaded" },
    );
    await page.locator("button.button-history").waitFor({ state: "visible" });
    if (!here(base)) throw Error("Unexpected client page");
    if (!(await page.locator("button.button-history.active").count()))
      await page.locator("button.button-history").click();
    const g = await readGrid(start);
    const cards = g.cards.filter((c) => c.date >= from && c.date <= to);
    for (const c of cards) {
      const workout_id = c.key.slice("workout-title-".length);
      const prev = [...state.workouts, ...state.excluded].find(
        (w) => w.workout_id === workout_id,
      );
      if (prev) {
        if (
          prev.calendar_date !== c.date ||
          prev.calendar_title !== c.title ||
          c.missed !== (prev.reason === "missed")
        )
          throw Error("Changed workout. Use a fresh output folder.");
        continue;
      }
      const meta = {
        workout_id,
        calendar_date: c.date,
        calendar_title: c.title,
      };
      if (c.missed) state.excluded.push({ ...meta, reason: "missed" });
      else {
        if (!here(base)) throw Error("Client changed");
        await page
          .locator(
            '.workout-cell-title.tracked-workout[data-for="' + c.key + '"]',
          )
          .click();
        const raw = await stable(
          async () =>
            here(base + "/" + workout_id + "/history")
              ? await page.evaluate(modalDOM)
              : null,
          Math.min(delay, 800),
        );
        const w = normalize({ ...meta, ...raw });
        if (
          w.exercises.some((e) => e.sets.some((s) => s.status === "recorded"))
        )
          state.workouts.push(w);
        else
          state.excluded.push({
            ...w,
            reason:
              w.info.tracked === 0 &&
              w.exercises.every((e) =>
                e.sets.every((s) => s.status === "missed"),
              )
                ? "unperformed"
                : "unknown",
          });
        save(file, state);
        await page.locator(".workout-history-modal .close-button").click();
        await page
          .locator(".workout-history-modal")
          .waitFor({ state: "hidden" });
        await page.waitForURL((url) => url.origin + url.pathname === base);
      }
      save(file, state);
    }
    if (JSON.stringify(g) !== JSON.stringify(await readGrid(start)))
      throw Error("Calendar changed during capture");
    const saved = [...state.workouts, ...state.excluded].filter(
      (w) => w.calendar_date >= start && w.calendar_date <= shift(start, 27),
    );
    if (saved.length !== cards.length) throw Error("Card inventory mismatch");
    state.done.push(start);
    save(file, state);
  }
  state.status = "scanned";
  state.counts = totals(state);
  save(file, state);
  return state;
}
