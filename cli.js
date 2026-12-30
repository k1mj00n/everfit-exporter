#!/usr/bin/env node
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import { homedir } from "node:os";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { chromium } from "playwright";
import { select, origin, extract, windows, save } from "./core.js";

const str = { type: "string" },
  flag = { type: "boolean" };
const { values: o } = parseArgs({
  options: {
    client: { ...str, multiple: true },
    all: flag,
    list: flag,
    help: flag,
    roster: str,
    expect: str,
    from: str,
    to: str,
    out: str,
    channel: str,
    directory: str,
    batch: flag,
    setup: flag,
    saved: flag,
  },
});
if (o.help) {
  console.log(
    'everfit-export [--setup | --list | --client "Exact Name" ... | --all --expect N] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--saved | --roster file.json | --directory URL] [--out folder] [--channel msedge|chrome|chromium] [--batch]',
  );
  process.exit();
}
const rl = createInterface({ input: process.stdin, output: process.stdout });
async function ask(q) {
  if (o.batch || !process.stdin.isTTY)
    throw Error(
      "Interactive input required. Run once in a terminal or supply all options.",
    );
  return (await rl.question(q + " ")).trim();
}
import { discover } from "./directory.js";
let context;
async function run() {
  if (o.client && o.all) throw Error("Choose one selection mode");
  const channel = o.channel || "msedge";
  if (!["msedge", "chrome", "chromium"].includes(channel))
    throw Error("Unknown browser");
  const config = join(
    homedir(),
    ".everfit-exporter",
    channel + "-settings.json",
  );
  if (o.saved) {
    if (o.setup || o.roster || o.directory)
      throw Error("Use --saved by itself for directory settings");
    const settings = JSON.parse(readFileSync(config, "utf8"));
    o.directory = settings.directory;
    o.from ??= settings.from;
    if (o.all) o.expect ??= settings.expected;
  }
  if (o.setup && (o.roster || o.batch || o.all || o.client || o.list))
    throw Error("Run --setup separately in a terminal");
  async function open() {
    context = await chromium.launchPersistentContext(
      join(homedir(), ".everfit-exporter", channel),
      {
        channel: channel === "chromium" ? undefined : channel,
        headless: false,
        viewport: null,
        args: ["--start-maximized"],
      },
    );
    const page = context.pages()[0] || (await context.newPage());
    page.setDefaultTimeout(30000);
    const url = new URL(o.directory || origin);
    if (url.origin !== origin || url.username || url.password)
      throw Error("Use an Everfit directory URL");
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    if (!o.batch)
      await ask(
        "Sign in here if needed." +
          (o.roster
            ? ""
            : " Open the unfiltered client directory in this tab and scroll to the top.") +
          " Press Enter when ready.",
      );
    if (new URL(page.url()).origin !== origin)
      throw Error("Sign in to Everfit first");
    return page;
  }
  let page, rows;
  if (o.roster)
    rows = JSON.parse(readFileSync(o.roster, "utf8").replace(/^\uFEFF/, ""));
  else {
    if (o.batch && !o.directory)
      throw Error("Batch mode requires --directory or --roster");
    page = await open();
    if (o.batch)
      await page.locator('a[href*="/home/client/"]').first().waitFor();
    rows = await discover(page);
  }
  const list = select(rows, [], true);
  if (o.setup) {
    console.table(list);
    const expected = await ask(
      "Verify every name and ID. Enter the actual directory count to confirm:",
    );
    select(list, [], true, expected);
    const from = await ask(
      "First possible training date for this workspace (YYYY-MM-DD):",
    );
    windows(from, new Date().toLocaleDateString("sv-SE"));
    const url = new URL(page.url());
    if (url.search || url.hash)
      throw Error(
        "Use a clean directory URL without query parameters or fragments",
      );
    save(config, { directory: url.href, from, expected });
    console.log(
      "Saved settings. Run with --saved to reuse this directory and start date.",
    );
    return;
  }
  if (o.list) {
    console.log(JSON.stringify(list, null, 2));
    return;
  }
  if (!o.client && !o.all) {
    console.table(list);
    const choice = await ask(
      "Type ALL or exact names/IDs separated by commas:",
    );
    if (choice === "ALL") o.all = true;
    else o.client = choice.split(",").map((x) => x.trim());
  }
  if (o.all && !o.roster && !o.expect)
    o.expect = await ask("How many clients are in the intended directory?");
  const clients = select(list, o.client, o.all, o.expect);
  const from = o.from || (await ask("Earliest date to scan (YYYY-MM-DD):"));
  const to = o.to || new Date().toLocaleDateString("sv-SE");
  const starts = windows(from, to);
  const dir = resolve(o.out || "everfit-exports", from + "_" + to);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  page = page || (await open());
  const report = {
    from,
    to,
    windows: starts.length,
    clients: clients.map((c) => ({ id: c.id, status: "pending" })),
  };
  const manifest = join(dir, "run-" + Date.now() + ".json");
  save(manifest, report);
  for (const [i, c] of clients.entries()) {
    try {
      const data = await extract(page, c, from, to, join(dir, c.id + ".json"));
      Object.assign(report.clients[i], {
        status: data.status,
        counts: data.counts,
      });
      console.log(i + 1, "/", clients.length, data.counts);
    } catch (e) {
      report.clients[i].status = "partial";
      console.error("Profile", i + 1, e.message.split("\n")[0]);
      process.exitCode = 1;
    }
    save(manifest, report);
    if (context.pages().length === 0) break;
  }
  console.log("Report:", manifest);
}
try {
  await run();
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  rl.close();
  await context?.close();
}
