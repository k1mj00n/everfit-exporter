const shift = (d, n) =>
  new Date(Date.parse(d + "T00:00Z") + 86400000 * n).toISOString().slice(0, 10);
function parseSet(raw, missed, number, name) {
  const s = {
    number,
    status: missed ? "missed" : raw ? "recorded" : "unknown",
    actual_raw: missed ? null : raw || null,
    weight_value: null,
    weight_unit: null,
    repetitions: null,
    classification: null,
    per_side: null,
    assistance: null,
    duration_seconds: null,
    distance: null,
    parse_status: missed ? "absent" : "review",
  };
  if (missed || !raw) return s;
  const w = raw.match(/^(\d+(?:\.\d+)?)\s*(kg|lbs?)\s*[x×]\s*(\d+)$/i);
  const r = raw.match(/^(\d+)(?:\s*reps?)?$/i);
  const time = raw.match(/^(\d+(?:\.\d+)?)\s*(s|sec|seconds?|min|minutes?)$/i);
  const dist = raw.match(/^(\d+(?:\.\d+)?)\s*(km|m|mi|ft)$/i);
  if (w) {
    s.weight_value = +w[1];
    s.weight_unit = w[2].toLowerCase();
    s.repetitions = +w[3];
    if (/\bassist(ed|ance)?\b/i.test(name))
      s.load_review = "possible_assistance";
  } else if (r) s.repetitions = +r[1];
  else if (time) s.duration_seconds = +time[1] * (/^m/i.test(time[2]) ? 60 : 1);
  else if (dist) s.distance = { value: +dist[1], unit: dist[2].toLowerCase() };
  else return s;
  s.parse_status = "parsed";
  return s;
}
function summary(raw) {
  const one = (re) => {
    const m = [...raw.matchAll(re)];
    return m.length === 1 ? m[0] : null;
  };
  const num = (re) => {
    const v = one(re)?.[1];
    return v == null ? null : Number(v.replaceAll(",", ""));
  };
  const minutes = num(/^(\d+)\r?\nTraining Min$/gim);
  const count = one(/^(\d+)\/(\d+) exercises tracked$/gim);
  const lift = one(/ lifted ([\d,.]+) (kg|lbs?)$/gim);
  return {
    raw_minutes: minutes,
    minutes,
    personal_bests: num(/^(\d+)\r?\nPersonal Bests$/gim),
    tracked: count ? +count[1] : null,
    listed_in_summary: count ? +count[2] : null,
    volume: lift
      ? { value: Number(lift[1].replaceAll(",", "")), unit: lift[2] }
      : null,
    time_ui: one(/^([A-Za-z]+ \d+ \| .+)$/gm)?.[1] ?? null,
    timezone_verified: false,
    rating: one(/^CLIENT RATING\r?\n(?!No rating)(.+)$/gim)?.[1] ?? null,
  };
}
function calendarDOM() {
  const cells = [...document.querySelectorAll(".calendar-cell")];
  return {
    history: !!document.querySelector("button.button-history.active"),
    start: document
      .querySelector(".calendar-nav .form-control")
      ?.getAttribute("value"),
    error: /failed to (fetch|load)|something went wrong|network error/i.test(
      document.body.innerText,
    ),
    overflow: cells.some((c) => /\+\s*\d+\s+more workouts?/i.test(c.innerText)),
    cells: cells.map((c) => ({
      day: parseInt(c.innerText, 10),
      cards: [...c.querySelectorAll(".workout-cell-title.tracked-workout")].map(
        (e) => ({
          key: e.getAttribute("data-for"),
          title: e.innerText.trim(),
          cell_text: c.innerText
            .split("\n")
            .filter((x) => /exercises tracked/i.test(x)),
          missed:
            c.querySelectorAll(".workout-cell-title.tracked-workout").length ===
              1 && c.innerText.split("\n").some((x) => x.trim() === "Missed"),
        }),
      ),
    })),
  };
}
function grid(x) {
  if (x.error) throw Error("visible-load-error");
  if (x.history && x.overflow)
    throw Error(
      "calendar-overflow: maximize Edge or expand hidden workout cards before capture",
    );
  const m = x.start?.match(/^(\d\d?)\/(\d\d?)\/(\d{4})$/);
  if (!x.history || !m || x.cells.length !== 28) return null;
  const start =
    m[3] + "-" + m[1].padStart(2, "0") + "-" + m[2].padStart(2, "0");
  if (
    shift(start, 0) !== start ||
    x.cells.some((c, i) => c.day !== Number(shift(start, i).slice(-2)))
  )
    return null;
  const cards = x.cells.flatMap((c, i) =>
    c.cards.map((v) => ({ ...v, date: shift(start, i) })),
  );
  if (
    cards.some((c) => !/^workout-title-[a-z0-9]+$/i.test(c.key)) ||
    new Set(cards.map((c) => c.key)).size !== cards.length
  )
    throw Error("invalid-card-ids");
  return { start, cards };
}
function modalDOM() {
  const m = document.querySelector(".workout-history-modal");
  if (!m?.innerText.includes("Workout Details")) return null;
  const exercises = [...m.querySelectorAll(".set-history__item")].map(
    (e, i) => ({
      order: i + 1,
      name: e.querySelector(".exercise-name")?.innerText.trim(),
      sets: [...e.querySelectorAll("li")].map((s) => ({
        missed: /Missed/i.test(s.innerText),
        raw: s.querySelector(".track-value")?.innerText.trim() || null,
      })),
    }),
  );
  if (!exercises.length || exercises.some((e) => !e.name || !e.sets.length))
    return null;
  return {
    summary_raw: m.innerText.split("Workout Details")[0].trim(),
    exercises,
  };
}
function normalize(w) {
  const exercises = w.exercises.map((e) => ({
    ...e,
    sets: e.sets.map((s, i) => parseSet(s.raw, s.missed, i + 1, e.name)),
  }));
  const info = summary(w.summary_raw),
    warnings = [];
  if (
    info.tracked !==
    exercises.filter((e) => e.sets.some((s) => s.status === "recorded")).length
  )
    warnings.push("tracked-count");
  if (info.listed_in_summary !== exercises.length)
    warnings.push("listed-count");
  if (
    exercises.some((e) =>
      e.sets.some((s) => s.parse_status === "review" || s.load_review),
    )
  )
    warnings.push("set-review");
  return { ...w, info, exercises, warnings };
}

export { shift, grid, calendarDOM, modalDOM, normalize, parseSet, summary };
