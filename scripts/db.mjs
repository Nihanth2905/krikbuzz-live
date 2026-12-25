import "dotenv/config";
import EmbeddedPostgres from "embedded-postgres";
import fs from "node:fs";
import path from "node:path";
const u = new URL(process.env.DATABASE_URL);
if (u.hostname !== "localhost") throw Error("Local database only");
const databaseDir = path.resolve(".pgdata");
const pg = new EmbeddedPostgres({
  databaseDir,
  user: u.username,
  password: u.password,
  port: +u.port,
  persistent: true,
  authMethod: "scram-sha-256",
  initdbFlags: ["--encoding=UTF8"],
  autoRehydrateSymlinks: true,
});
if (!fs.existsSync(path.join(databaseDir, "PG_VERSION"))) await pg.initialise();
await pg.start();
const client = pg.getPgClient();
await client.connect();
try {
  const name = u.pathname.slice(1);
  if (
    !(await client.query("SELECT 1 FROM pg_database WHERE datname=$1", [name]))
      .rowCount
  )
    await client.query(
      "CREATE DATABASE " +
        client.escapeIdentifier(name) +
        " ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'",
    );
} finally {
  await client.end();
}
console.log("Local database ready");
process.once("SIGINT", () => pg.stop());
process.once("SIGTERM", () => pg.stop());
