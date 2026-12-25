export const names = [
  [
    "R. Sharma",
    "S. Gill",
    "V. Kohli",
    "S. Yadav",
    "R. Pant",
    "H. Pandya",
    "R. Jadeja",
    "A. Patel",
    "J. Bumrah",
    "M. Siraj",
    "K. Yadav",
  ],
  [
    "T. Head",
    "M. Marsh",
    "S. Smith",
    "G. Maxwell",
    "J. Inglis",
    "T. David",
    "M. Stoinis",
    "P. Cummins",
    "M. Starc",
    "A. Zampa",
    "J. Hazlewood",
  ],
];
export const buckets = ["0-5", "6-10", "11+"];
export function points(bucket: string, total: number) {
  return [10, 3, 0][
    Math.abs(buckets.indexOf(bucket) - (total <= 5 ? 0 : total <= 10 ? 1 : 2))
  ];
}
export function initial(
  cycle = 1,
  innings = 1,
  first = 0,
  firstW = 0,
  firstBalls = 0,
) {
  return {
    cycle,
    innings,
    first,
    firstW,
    firstBalls,
    runs: 0,
    wickets: 0,
    legal: 0,
    extras: 0,
    rate: 0,
    overRuns: 0,
    striker: 0,
    other: 1,
    ended: false,
    free: false,
    bat: names[innings - 1].map((name) => ({
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
    })),
    bowl: names[2 - innings]
      .slice(-5)
      .map((name) => ({ name, runs: 0, balls: 0, wickets: 0 })),
  };
}
export type State = ReturnType<typeof initial>;
export const overs = (n: number) => Math.floor(n / 6) + "." + (n % 6);
export function next(s: State) {
  return !s.ended
    ? s
    : s.innings === 1
      ? initial(s.cycle, 2, s.runs, s.wickets, s.legal)
      : initial(s.cycle + 1);
}
export function target(s: State) {
  const a = next(s);
  return {
    cycle: a.cycle,
    innings: a.innings,
    over:
      Math.floor(a.legal / 6) +
      2 -
      Number(a.legal > 0 && a.legal % 6 === 0 && a.overRuns === 0),
  };
}
export function allowed(s: State, i: number, o: number) {
  let t = target(s);
  return i === t.innings && o === t.over && o <= 20;
}
export function play(
  prev: State,
  event = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 3, 4, 4, 6, "W", "Wd", "Nb"][
    Math.floor(Math.random() * 20)
  ],
) {
  const s = structuredClone(next(prev)),
    over = Math.floor(s.legal / 6) + 1,
    batter = s.bat[s.striker],
    bowler = s.bowl[(over - 1) % 5];
  if (s.free && event === "W") event = 0;
  const legal = event !== "Wd" && event !== "Nb",
    runs = typeof event === "number" ? event : legal ? 0 : 1,
    label = String(event);
  const position = over - 1 + "." + ((s.legal % 6) + 1);
  s.runs += runs;
  s.overRuns += runs;
  bowler.runs += runs;
  if (event !== "Wd") batter.balls++;
  if (!legal) {
    s.extras++;
    if (event === "Nb") s.free = true;
  } else {
    s.free = false;
    s.legal++;
    bowler.balls++;
    if (event === "W") {
      bowler.wickets++;
      s.wickets++;
      if (s.wickets < 10) s.striker = s.wickets + 1;
    } else {
      batter.runs += runs;
      if (runs === 4) batter.fours++;
      if (runs === 6) batter.sixes++;
      if (runs % 2) [s.striker, s.other] = [s.other, s.striker];
    }
    if (s.legal % 6 === 0) [s.striker, s.other] = [s.other, s.striker];
  }
  s.rate = s.legal ? Number(((6 * s.runs) / s.legal).toFixed(2)) : 0;
  s.ended =
    s.legal === 120 ||
    s.wickets === 10 ||
    (s.innings === 2 && s.runs > s.first);
  const complete = s.ended || (legal && s.legal % 6 === 0),
    total = s.overRuns;
  if (complete) s.overRuns = 0;
  const result =
    label === "W"
      ? "OUT! Bowled."
      : label === "Wd"
        ? "Wide, one extra."
        : label === "Nb"
          ? "No-ball, free hit follows."
          : [
              "No run.",
              "One run.",
              "Two runs.",
              "Three runs.",
              "FOUR! Boundary.",
              "",
              "SIX!",
            ][runs];
  return {
    state: s,
    over,
    position,
    label,
    runs,
    legal,
    total,
    complete,
    batter: batter.name,
    bowler: bowler.name,
    result,
  };
}
export type Delivery = ReturnType<typeof play>;
export type Feed = Delivery & {
  seq: number;
  commentary?: string;
  createdAt: string;
};
