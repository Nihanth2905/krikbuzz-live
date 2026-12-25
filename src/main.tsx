import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowRight,
  Radio,
  Sun,
  Moon,
  Send,
  Trophy,
  MessagesSquare,
  Sparkles,
  ChartNoAxesColumn,
  Lock,
  WifiOff,
  Target,
  LogOut,
} from "lucide-react";
import { useMatch, api, base } from "./api";
import { buckets, overs, target, initial } from "../server/game";
import "./style.css";
import { Voice, Extras } from "./extras";
function App() {
  const { balls, status, rows, chat } = useMatch();
  const b = balls[0],
    s = b?.state || initial(),
    t = target(s),
    key = [t.cycle, t.innings, t.over].join("/");
  const [dark, theme] = useState(localStorage.dark === "true"),
    [page, route] = useState(location.hash),
    [user, session] = useState(localStorage.name || ""),
    [error, alert] = useState(""),
    [reply, respond] = useState(""),
    [pick, select] = useState(""),
    [tab, show] = useState("Commentary");
  const signup = page === "#signup",
    login = page === "#login" || signup;
  useEffect(() => {
    window.onhashchange = () => {
      route(location.hash);
      alert("");
    };
  }, []);
  useEffect(() => {
    let active = true;
    select("");
    if (user)
      api(base + "predictions")
        .then((ps) => {
          if (active)
            select(
              ps.find(
                (p: any) => [p.cycle, p.innings, p.over].join("/") === key,
              )?.bucket || "",
            );
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [key, user]);
  async function run(fn: () => Promise<void>) {
    alert("");
    try {
      await fn();
    } catch (e) {
      alert((e as Error).message);
    }
  }
  function requireUser() {
    if (user) return true;
    location.hash = "login";
    return false;
  }
  const active = status === "Connected",
    locked = !!pick || t.over > 20 || s.ended || !active;
  const bowl = s.bowl[(b?.over - 1 || 0) % 5];
  const recent = balls.filter(
    (x) => x.state.cycle === s.cycle && x.state.innings === s.innings,
  );
  return (
    <div className={dark ? "dark" : ""}>
      <header>
        <nav>
          <a href="#" className="brand">
            <Activity />
            Krikbuzz <i>Live</i>
          </a>
          <a className="navlink" href="#">
            Match centre
          </a>
          <a className="hidden md:block" href="#board">
            Leaderboard
          </a>
          <span className="grow" />
          <button
            aria-label="Switch theme"
            onClick={() => {
              localStorage.dark = String(!dark);
              theme(!dark);
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          {user ? (
            <button
              onClick={() => {
                delete localStorage.token;
                delete localStorage.name;
                session("");
              }}
              aria-label="Sign out"
            >
              {user.slice(0, 12)} <LogOut />
            </button>
          ) : (
            <a className="primary" href="#login">
              Sign in <ArrowRight />
            </a>
          )}
        </nav>
      </header>
      {error && (
        <button role="alert" className="error" onClick={() => alert("")}>
          {error} ×
        </button>
      )}
      {login ? (
        <main className="auth">
          <section>
            <h2>{signup ? "Join Krikbuzz" : "Welcome back"}</h2>
            <form
              key={page}
              onSubmit={(e) => {
                e.preventDefault();
                const body = Object.fromEntries(new FormData(e.currentTarget));
                run(async () => {
                  const r = await api(
                    "/api/auth/" + (signup ? "signup" : "login"),
                    body,
                  );
                  localStorage.token = r.token;
                  localStorage.name = r.user.name;
                  session(r.user.name);
                  location.hash = "";
                });
              }}
            >
              {signup && (
                <label>
                  Display name
                  <input required name="name" maxLength={40} />
                </label>
              )}
              <label>
                Email
                <input required type="email" name="email" />
              </label>
              <label>
                Password
                <input required type="password" name="password" minLength={6} />
              </label>
              <button className="primary">
                {signup ? "Create account" : "Sign in"}
              </button>
              <a href={signup ? "#login" : "#signup"}>
                {signup
                  ? "Already registered? Sign in"
                  : "New fan? Create account"}
              </a>
            </form>
          </section>
        </main>
      ) : (
        <main>
          <div className="flex items-center justify-between mb-5">
            <div>
              <small>T20 INTERNATIONAL · SIMULATION</small>
              <h1>India vs Australia</h1>
            </div>
            <span role="status" className="connection">
              {active ? <Radio /> : <WifiOff />}
              {status}
            </span>
          </div>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.85fr)_minmax(320px,1fr)] items-start">
            <article>
              <section className="hero">
                <div className="flex items-center gap-3">
                  <strong className="live">
                    {active ? "LIVE" : b ? "CACHED" : "LOADING"}
                  </strong>{" "}
                  {s.innings === 1 ? "1st" : "2nd"} innings{" "}
                  <span className="grow" />
                  T20 · 20 overs
                </div>
                {[0, 1].map((i) => {
                  const a = s.innings === i + 1;
                  return (
                    <div className={"team " + (a ? "batting" : "")} key={i}>
                      <span className={i ? "aus" : "ind"}>
                        {i ? "✦ ✶" : "◉"}
                      </span>
                      {i ? "Australia" : "India"}
                      {a && <span className="bat" />}
                      <span className="grow" />
                      {a ? (
                        <>
                          <b>
                            {s.runs}/{s.wickets}
                          </b>
                          <em>({overs(s.legal)})</em>
                        </>
                      ) : s.innings === 1 ? (
                        <em>Yet to bat</em>
                      ) : (
                        <>
                          {s.first}/{s.firstW} <em>({overs(s.firstBalls)})</em>
                        </>
                      )}
                    </div>
                  );
                })}
                <div className="summary">
                  {!b
                    ? "Waiting for first delivery…"
                    : s.ended
                      ? s.innings === 1
                        ? "Innings complete"
                        : s.runs > s.first
                          ? "Australia win"
                          : s.runs === s.first
                            ? "Match tied"
                            : "India win"
                      : s.innings === 1
                        ? "India batting first"
                        : "Australia need " +
                          (s.first + 1 - s.runs) +
                          " from " +
                          (120 - s.legal) +
                          " balls"}{" "}
                  <span>
                    CRR <b>{s.rate.toFixed(2)}</b>
                  </span>
                </div>
              </section>
              <section className="strip">
                <small>This over</small>
                {recent
                  .filter((x) => x.over === b.over)
                  .reverse()
                  .map((x) => (
                    <strong className={"chip c" + x.label} key={x.seq}>
                      {x.label}
                    </strong>
                  ))}
                <span className="grow" />
                <b>{b?.total || 0} runs</b>
              </section>
              <section>
                <div className="tabs">
                  {["Commentary", "Scorecard"].map((x) => (
                    <button
                      key={x}
                      aria-pressed={tab === x}
                      onClick={() => show(x)}
                    >
                      {x}
                    </button>
                  ))}
                </div>
                {tab === "Commentary" ? (
                  <>
                    {!b && "Loading deliveries…"}
                    {recent.slice(0, 20).map((x) => (
                      <div key={x.seq} className="ball">
                        <small>{x.position}</small>
                        <strong className={"chip c" + x.label}>
                          {x.label}
                        </strong>
                        <div>
                          <b>
                            {x.bowler} to {x.batter}
                          </b>
                          <p>{x.commentary || x.result}</p>
                        </div>
                      </div>
                    ))}
                  </>
                ) : (
                  <>
                    <table>
                      <thead>
                        <tr>
                          <th>Batting</th>
                          <th>R</th>
                          <th>B</th>
                          <th>4s</th>
                          <th>6s</th>
                          <th>SR</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.bat.map((x, i) => (
                          <tr key={i}>
                            <td>
                              {x.name}
                              {i === s.striker && !s.ended ? " *" : ""}
                            </td>
                            <td>{x.runs}</td>
                            <td>{x.balls}</td>
                            <td>{x.fours}</td>
                            <td>{x.sixes}</td>
                            <td>
                              {((100 * x.runs) / (x.balls || 1)).toFixed(1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    Extras {s.extras}
                    <table>
                      <thead>
                        <tr>
                          <th>Bowling</th>
                          <th>O</th>
                          <th>R</th>
                          <th>W</th>
                          <th>Econ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.bowl.map((x) => (
                          <tr key={x.name}>
                            <td>
                              {x.name}
                              {x === bowl ? " *" : ""}
                            </td>
                            <td>{overs(x.balls)}</td>
                            <td>{x.runs}</td>
                            <td>{x.wickets}</td>
                            <td>
                              {x.balls
                                ? ((6 * x.runs) / x.balls).toFixed(2)
                                : "–"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </section>
            </article>
            <aside>
              <section>
                <h2>
                  <Target />
                  Predict the over <span className="grow" />
                  <small>{locked ? "LOCKED" : "OPEN"}</small>
                </h2>
                <p>
                  {t.over > 20
                    ? "Final over in progress"
                    : "How many runs in over " + t.over + "?"}
                </p>
                <div className="choices">
                  {buckets.map((bucket) => (
                    <button
                      key={bucket}
                      disabled={locked}
                      aria-pressed={pick === bucket}
                      onClick={() =>
                        requireUser() &&
                        run(async () => {
                          await api(base + "predictions", { ...t, bucket });
                          select(bucket);
                        })
                      }
                    >
                      {bucket}
                    </button>
                  ))}
                </div>
                <p className="caption">
                  <Lock />{" "}
                  {pick
                    ? "Pick saved · " + pick
                    : "10 pts exact · 3 pts adjacent"}
                </p>
              </section>
              <section>
                <h2>
                  <Sparkles />
                  Ask the Match
                </h2>
                <p>Answers from the live scorecard</p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const question = e.currentTarget.question.value;
                    respond("Checking…");
                    run(async () => {
                      try {
                        respond((await api(base + "ask", { question })).answer);
                      } catch (e) {
                        respond("");
                        throw e;
                      }
                    });
                  }}
                >
                  <input
                    required
                    name="question"
                    placeholder="What’s the run rate?"
                    aria-label="Ask the Match"
                  />
                  <Voice />
                  <button aria-label="Ask">
                    <ArrowRight />
                  </button>
                </form>
                <div aria-live="polite">{reply}</div>
              </section>
              <section>
                <h2>
                  <MessagesSquare />
                  Fan chat
                </h2>
                <div className="chat" role="log">
                  {chat.length ? (
                    chat
                      .slice(-12)
                      .reverse()
                      .map((x) => (
                        <p key={x.id}>
                          <b>{x.user.name}</b> {x.text}
                        </p>
                      ))
                  ) : (
                    <p>Start the conversation.</p>
                  )}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const input = e.currentTarget.message;
                    if (requireUser())
                      run(async () => {
                        await api(base + "chat", { text: input.value });
                        input.value = "";
                      });
                  }}
                >
                  <input
                    name="message"
                    required
                    maxLength={280}
                    aria-label="Chat message"
                    placeholder="Say something…"
                  />
                  <button aria-label="Send">
                    <Send />
                  </button>
                </form>
              </section>
              <section id="board">
                <h2>
                  <Trophy />
                  Leaderboard
                </h2>
                {!rows.length && <p>Make a prediction to join the table.</p>}
                {rows.map((x, i) => (
                  <div className="flex gap-3 py-2" key={x.id}>
                    <ChartNoAxesColumn />
                    {i + 1}. {x.name}
                    <b className="ml-auto">{x.points} pts</b>
                  </div>
                ))}
              </section>
              <Extras requireUser={requireUser} />
            </aside>
          </div>
        </main>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
