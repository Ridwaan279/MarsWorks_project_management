/**
 * Moves the ARC milestones to the dates in the ARC'27 manual (section 2.3.1;
 * the same in v.1 and v.2).
 *
 * The planner was drawn up on an earlier year's pattern, with separate early
 * and late video deadlines. ARC'27 has one: the video goes in with the
 * reports. "Early" and "late" are now about the application.
 *
 * Production deploys run this (see scripts/sync-schema.mjs), and it acts
 * once: only while all three old milestones are still there under their old
 * names and dates. After that, or if anyone has changed them by hand, it
 * leaves milestones alone, so later edits and deletions are safe. The Google
 * Sheet picks the change up on its next sync.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { loadLocalEnv } from "./load-env";
import { PrismaClient } from "../src/generated/prisma";

loadLocalEnv();

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  console.error("[calendar] Neither DIRECT_URL nor DATABASE_URL is set.");
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 2 }) });

/** The sheet sync's lock (src/lib/sheets/sync.ts), so the two never overlap. */
const SYNC_LOCK = 0x5ee75;

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const MOVED = [
  { was: "ARC Video Submissions Open", on: "2027-02-15", name: "ARC video and report submissions open", date: "2026-12-13" },
  { was: "ARC Early Video Deadline", on: "2027-03-15", name: "ARC early application due", date: "2027-02-28" },
  { was: "ARC Late Video Deadline", on: "2027-04-15", name: "ARC video, reports and application due", date: "2027-03-31" },
];

const NEW = [
  { name: "ARC landing site proposal due", date: "2027-01-05" },
  { name: "ARC finalists announced", date: "2027-04-20" },
  { name: "ARC finalist fee due", date: "2027-05-02" },
  { name: "ARC science report due", date: "2027-06-01" },
  { name: "ARC Arcanaut forms due", date: "2027-06-15" },
];

async function main() {
  const done = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`select pg_advisory_xact_lock(${SYNC_LOCK})`;
    const existing = await tx.milestone.findMany({ select: { id: true, name: true, targetDate: true } });
    const moves = MOVED.map((m) => ({
      ...m,
      id: existing.find((e) => e.name === m.was && e.targetDate.getTime() === day(m.on).getTime())?.id,
    }));
    if (moves.some((m) => !m.id)) return false;

    for (const m of moves) {
      await tx.milestone.update({ where: { id: m.id }, data: { name: m.name, targetDate: day(m.date) } });
    }
    const names = new Set(existing.map((e) => e.name));
    await tx.milestone.createMany({
      data: NEW.filter((m) => !names.has(m.name)).map((m) => ({ name: m.name, targetDate: day(m.date) })),
    });
    return true;
  }, { timeout: 60_000, maxWait: 15_000 });
  console.log(done ? "[calendar] Moved the ARC milestones to the ARC'27 dates." : "[calendar] ARC milestones left as they are.");
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error("[calendar] Could not update the ARC milestones:", error);
    await prisma.$disconnect();
    process.exit(1);
  });
