import { db, seed } from "./db";
import bcrypt from "bcryptjs";
await seed();
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (ADMIN_EMAIL && ADMIN_PASSWORD) {
  if (ADMIN_PASSWORD.length < 12) throw Error("Use 12+ characters");
  const email = ADMIN_EMAIL.toLowerCase();
  const user = await db.user.upsert({
    where: { email },
    create: {
      email,
      name: "Match admin",
      role: "admin",
      password: await bcrypt.hash(ADMIN_PASSWORD, 12),
    },
    update: {},
  });
  if (user.role !== "admin")
    throw Error("Admin email already registered as fan");
}
await db.$disconnect();
