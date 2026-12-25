import fs from "node:fs";
import { randomBytes } from "node:crypto";
const pw = randomBytes(24).toString("hex");
fs.writeFileSync(
  ".env",
  fs
    .readFileSync(".env.example", "utf8")
    .replace("CHANGE_ME", pw)
    .replace("POSTGRES_PASSWORD=", "POSTGRES_PASSWORD=" + pw)
    .replace("JWT_SECRET=", "JWT_SECRET=" + randomBytes(40).toString("hex")),
  { flag: "wx" },
);
