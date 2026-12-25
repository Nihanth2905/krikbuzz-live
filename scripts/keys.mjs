import * as push from "web-push";
import fs from "node:fs";
const { publicKey, privateKey } = push.generateVAPIDKeys();
const env = fs.readFileSync(".env", "utf8");
if (/^VAPID_(PUBLIC|PRIVATE)_KEY=.+$/m.test(env))
  throw Error("Keys already configured");
fs.appendFileSync(
  ".env",
  "\nVAPID_PUBLIC_KEY=" +
    publicKey +
    "\nVAPID_PRIVATE_KEY=" +
    privateKey +
    "\n",
);
