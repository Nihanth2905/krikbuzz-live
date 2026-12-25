import "dotenv/config";
import { PrismaClient, Prisma, Ball } from "@prisma/client";
import { initial, play, points, State, Delivery } from "./game";
export const db = new PrismaClient();
export const state = (v: unknown) => v as State;
export const delivery = (b: Ball) => b.data as unknown as Delivery;
export const packet = (b: Ball) => ({
  ...delivery(b),
  ...b,
  data: undefined,
  type: "ball",
});
export async function seed() {
  await db.match.upsert({
    where: { id: "demo" },
    create: { id: "demo", state: initial() },
    update: {},
  });
}
export async function lock(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT id FROM "Match" WHERE id='demo' FOR UPDATE`;
  return tx.match.findUniqueOrThrow({ where: { id: "demo" } });
}
export async function advance(force: boolean) {
  return db.$transaction(async (tx) => {
    const m = await lock(tx);
    if (!force && Date.now() - m.updated.getTime() < 1850) return null;
    const d = play(state(m.state)),
      seq = m.seq + 1,
      { cycle, innings } = d.state;
    const key = { matchId: m.id, cycle, innings, over: d.over };
    const b = await tx.ball.create({ data: { ...key, seq, data: d } });
    await tx.match.update({
      where: { id: m.id },
      data: { seq, state: d.state, updated: new Date() },
    });
    if (d.complete) {
      for (const bucket of ["0-5", "6-10", "11+"])
        await tx.prediction.updateMany({
          where: { ...key, points: null, bucket },
          data: { points: points(bucket, d.total) },
        });
      if (d.state.ended)
        await tx.prediction.updateMany({
          where: { matchId: m.id, cycle, innings, points: null },
          data: { points: 0 },
        });
    }
    return b;
  });
}
export async function leaders() {
  return db.$queryRaw`SELECT u.id,u.name,coalesce(sum(p.points),0)::int AS points FROM "Prediction" p JOIN "User" u ON u.id=p."userId" WHERE p."matchId"='demo' GROUP BY u.id ORDER BY points DESC,u.id LIMIT 50`;
}
