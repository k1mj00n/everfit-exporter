export async function discover(page) {
  const rows = new Map();
  for (let i = 0; i < 500; i++) {
    const result = await page.evaluate((first) => {
      const links = [...document.querySelectorAll("a[href]")].filter(
        (a) =>
          a.getClientRects().length &&
          a.origin === location.origin &&
          /^\/home\/client\/[a-z0-9]+(\/|$)/i.test(a.pathname),
      );
      const items = links
        .map((a) => ({
          id: a.pathname.split("/")[3],
          name: a.innerText.trim().split("\n")[0],
        }))
        .filter((x) => x.name);
      let el = links[0]?.parentElement;
      while (
        el &&
        !(
          el.scrollHeight > el.clientHeight &&
          /auto|scroll/.test(getComputedStyle(el).overflowY)
        )
      )
        el = el.parentElement;
      el = el || document.scrollingElement;
      if (first) el.scrollTop = 0;
      const pos = el.scrollTop;
      el.scrollTop += Math.max(1, Math.floor(el.clientHeight * 0.8));
      return { items, end: pos === el.scrollTop };
    }, i === 0);
    for (const row of result.items) rows.set(JSON.stringify(row), row);
    if (result.end) return [...rows.values()];
    await page.waitForTimeout(500);
  }
  throw Error("Roster scroll limit. Use --roster.");
}
