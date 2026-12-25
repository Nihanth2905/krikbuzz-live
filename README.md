# Krikbuzz Live

A simulated India–Australia T20 match centre. Node 24 serves a React 19 dashboard, HTTP API and native WebSockets on one origin. The demo starts from the last committed match state after a restart. No external cricket feed is required.

## Start locally

Use Node 24 and npm. On Windows use npm.cmd if PowerShell blocks npm.ps1. From a fresh checkout run the following.

```sh
npm ci
npm run setup
npm run db
```

Leave the database terminal open. Setup creates a private .env once and refuses to overwrite it. Skip setup if it already exists. The optional embedded PostgreSQL helper is for development, stores its cluster under .pgdata and needs localhost port 5432. Keep the data directory out of cloud sync and never use this helper as the production database. For an existing PostgreSQL service, skip npm run db and set DATABASE_URL to its UTF-8 database.

In another terminal run the following.

```sh
npm run migrate
npm run build
npm run seed
npm start
```

Open http://localhost:3000. The seed is idempotent. For hot reload also run npm run dev and open http://localhost:5173 with the API running on port 3000. The service worker is registered only in a production build.

## Configuration

| Variable | Use |
| --- | --- |
| DATABASE_URL | Required PostgreSQL connection string |
| JWT_SECRET | Required random signing secret, at least 32 characters |
| POSTGRES_PASSWORD | Compose database password, generated hexadecimal value |
| PORT, HOST | HTTP and WS listener, default 127.0.0.1 port 3000. Compose binds all interfaces inside the container. |
| ADMIN_EMAIL, ADMIN_PASSWORD | Optional seed-only admin account, password at least 12 characters. Existing fans cannot be promoted by seed. Remove credentials from runtime after provisioning. |
| GEMINI_API_KEY, GEMINI_MODEL | Optional for local development. Set both to enable Gemini. Pick a model available to your account. |
| REDIS_URL, REDIS_CHANNEL | Optional Redis connection and isolated environment channel, defaults to krikbuzz:demo |
| VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT | Optional Web Push. Run node scripts/keys.mjs once to append keys and set VAPID_SUBJECT to a mailto URI for your operator. Keep these keys stable. |
| DOMAIN, TRUST_PROXY | Public DNS name and single trusted reverse proxy flag. Default trust is off. |

Keep secrets off the client and out of source control. Gemini receives chat text for classification, supported questions and approved score facts. With no key, chat uses a limited local abuse filter and scores use deterministic wording. If a configured classifier fails, chat returns 503. Unsupported questions never go to Gemini.

## Architecture and API

- server/game.ts models bowled wickets, wides, single-run no-balls, free hits and bat runs. Six legal deliveries make an over. Innings end at 120 legal deliveries, ten wickets or a successful chase. A cycle comprises two innings. Cricket rules outside those simulated events, such as run-outs, byes, rain adjustments and super overs, are excluded.
- server/db.ts locks the match row before each delivery or prediction. The same transaction writes the ball, cumulative state and any points. A composite primary key prevents duplicate picks. Only unscored rows settle. Completed partial overs count, and predictions for unplayed overs receive zero. Points accumulate across cycles.
- server/socket.ts registers a client before replay. Incoming commits advance its high-water mark while ordered pages drain from PostgreSQL. At the live handoff, sequences at or below the cursor are discarded. A forward jump starts another replay. Slow consumers disconnect and resume with their last processed sequence. Clients must persist their own cursor for durable consumption.
- server/ai.ts uses a closed set of question patterns and computes values in TypeScript from transactional score snapshots. Gemini can only choose exact verified sentences or three validated highlight indices. Every ball already has a deterministic description when sent. A verified AI line is stored and sent separately, so model latency cannot block scoring. No provider response is rendered as HTML.
- src/api.ts loads a bounded recent history then connects with the last sequence. Cached public deliveries support read-only offline reloads. Private responses are excluded from the service worker. Voice input requires a supported browser and microphone permission. Push requires a signed-in fan, configured VAPID keys and HTTPS or localhost. Use the toggle again to unsubscribe.

All HTTP bodies are JSON. Protected requests use Authorization: Bearer followed by the token. Tokens expire after 12 hours. The server looks up the current database role each time. Match routes below use demo. Other IDs return 404.

| Method and path | Contract |
| --- | --- |
| GET /api/health | {"status":"ok"} |
| POST /api/auth/signup | {email,password,name} returns {token,user}, always fan |
| POST /api/auth/login | {email,password} returns {token,user} |
| GET /api/matches | Array of score snapshots with seq, state and next prediction target |
| GET /api/matches/demo/balls?since=42 | {balls} strictly after seq 42 in ascending order. Optional recent=1 limits to newest 40 |
| WS /ws?matchId=demo&since=42 | Public feed. Ball packets have type "ball", seq, cycle, innings, over, position, label, runs, legal, state and createdAt. Other types are chat, leaderboard and commentary. Only balls advance the cursor. |
| POST /api/matches/demo/predictions | Bearer, {innings,over,bucket}. One-based innings and over. Optional cycle guards stale clients. Buckets 0-5, 6-10, 11+. Exact earns 10, adjacent 3, otherwise 0. A wide or no-ball also starts the over. |
| GET /api/matches/demo/predictions | Bearer, open picks for this fan |
| GET /api/matches/demo/leaderboard | Top 50 cumulative point totals |
| GET /api/matches/demo/chat | Most recent 50 messages in order |
| POST /api/matches/demo/chat | Bearer, {text}, maximum 280 characters. Five accepted messages per rolling ten seconds. Abuse returns 422, limits return 429. Markup rejected. |
| POST /api/matches/demo/ask | {question} returns {answer}. Try "Score?", "How many wickets?", "Run rate?", "Who is on strike?", "Fours?" or "Target?" |
| GET /api/matches/demo/summary | {ai,highlights} for the current innings snapshot |
| POST /api/matches/demo/simulate | Admin Bearer, advances one additional delivery |
| GET /api/push, POST /api/push | Read public key or register a browser subscription with Bearer |

## Verification

Run npm test with a PostgreSQL role allowed to create schemas. The integration suite creates and drops a unique test schema, exercises a real HTTP server, and reports p95 and maximum time from database insertion to socket receipt. Use synchronized clocks for cross-host measurements. Model tests stub the external HTTP boundary. Run npm run browser after building with Microsoft Edge installed. This launches a local app against the configured demo database and advances its simulation during the check. Run npm audit and npm run build before release.

## Deploy

1. Install Docker Engine with the Compose plugin. Generate .env with npm run setup or provision equivalent secrets. Use a unique hexadecimal POSTGRES_PASSWORD. Compose overrides DATABASE_URL for its internal database. Run docker compose up --build -d for loopback-only access. Check docker compose logs app and the health endpoint.
2. For public service point DNS to the host, open TCP 80 and 443, set DOMAIN to the hostname and TRUST_PROXY=1. Run docker compose --profile public up --build -d. Caddy terminates TLS, renews certificates and proxies upgrades. The client chooses wss on HTTPS. Keep the backend inaccessible from the public network. Validate the certificate, health, signup and reconnect from an external browser.
3. For Redis set REDIS_URL=redis://redis:6379 and add --profile redis before up. Use an authenticated private Redis service for distributed production. All replicas need the same PostgreSQL database, Redis channel and JWT secret. Run migrations once before rolling out replicas. Remove the fixed host port when adding replicas behind a load balancer. Pub/sub carries new events and a periodic head check repairs missed ball notifications from PostgreSQL. Chat and leaderboard snapshots refresh on reconnect.
4. Back up the database and test restore, configure alerts for event loop lag, replay backlog and Gemini errors, restrict migration privileges, and apply edge quotas before opening access. Keep durable volumes on upgrades. Do not use docker compose down -v unless intentionally discarding data.

## Capacity

The local load check covers 50 sockets. At 100,000 fans even 2 KB per ball every two seconds costs about 100 MB/s of aggregate payload before TLS and chat. Use multiple gateways with connection draining, tuned file descriptor limits, bounded output queues and regional fan-out. Cache recent encoded events and coalesce replay reads to handle reconnect storms. Partition historical balls, page large exports, materialize leaderboard totals, move push and model work to bounded queues, and enforce distributed quotas. Benchmark real payload sizes, p99 propagation, Redis outages and rolling reconnects before promising that capacity.
