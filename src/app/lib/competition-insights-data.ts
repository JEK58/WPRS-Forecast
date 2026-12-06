import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { db } from "@/server/db";
import { competition, competitionResult, usage } from "@/server/db/schema";
import {
  groupSnapshots,
  SNAPSHOT_DAYS,
  summarizeAccuracy,
  summarizeCompetitions,
  tracePilots,
} from "./competition-insights";

function snapshotCutoff(now: Date) {
  return new Date(now.getTime() - SNAPSHOT_DAYS * 86_400_000).toISOString();
}

async function fetchEventSnapshots(now: Date) {
  const rows = await db
    .select({
      capturedAt:
        sql`extract(epoch from ${usage.createdAt}::timestamptz) * 1000`.mapWith(
          Number,
        ),
      title: usage.compTitle,
      startDate: usage.startDate,
      endDate: usage.endDate,
      wprs: usage.wprs,
      potential: usage.potentialWprs,
      roster: sql`${usage.meta}->'roster'`,
      rankedRegistered: sql`case when not (${usage.meta} ? 'roster') then ${usage.meta}->'registered' end`,
      rankedConfirmed: sql`case when not (${usage.meta} ? 'roster') then ${usage.meta}->'confirmed' end`,
    })
    .from(usage)
    .where(
      and(
        isNull(usage.error),
        isNotNull(usage.compTitle),
        isNotNull(usage.startDate),
        isNotNull(usage.endDate),
        gte(usage.createdAt, sql`${snapshotCutoff(now)}::timestamptz`),
        lte(usage.createdAt, sql`${now.toISOString()}::timestamptz`),
        or(
          isNotNull(usage.wprs),
          isNotNull(usage.potentialWprs),
          sql`${usage.meta} ? 'roster'`,
        ),
      ),
    );

  return groupSnapshots(rows);
}

function recentCivlEvents(now: Date) {
  return and(
    eq(competition.discipline, "PG XC"),
    gte(competition.endDate, snapshotCutoff(now).slice(0, 10)),
    lte(competition.endDate, now.toISOString().slice(0, 10)),
  );
}

const officialEventFields = {
  id: competition.id,
  title: competition.competitionName,
  start: competition.startDate,
  end: competition.endDate,
  tasks: competition.tasks,
  score: competition.winnerScore,
};

export const fetchCompetitionInsights = unstable_cache(
  async () => {
    const now = new Date();
    return summarizeCompetitions(await fetchEventSnapshots(now), now);
  },
  ["competition-insights"],
  { revalidate: 300 },
);

export const fetchForecastAccuracy = unstable_cache(
  async () => {
    const now = new Date();
    const [events, official] = await Promise.all([
      fetchEventSnapshots(now),
      db
        .select(officialEventFields)
        .from(competition)
        .where(recentCivlEvents(now)),
    ]);
    return summarizeAccuracy(events, official, now);
  },
  ["forecast-accuracy"],
  { revalidate: 300 },
);

export async function fetchPilotRosterInsights(pilotIds: number[]) {
  const now = new Date();
  const [events, official, results] = await Promise.all([
    fetchEventSnapshots(now),
    db
      .select(officialEventFields)
      .from(competition)
      .where(recentCivlEvents(now)),
    db
      .select({
        eventId: competitionResult.competitionRowId,
        pilotId: competitionResult.civlId,
      })
      .from(competitionResult)
      .innerJoin(
        competition,
        eq(competition.id, competitionResult.competitionRowId),
      )
      .where(
        and(recentCivlEvents(now), inArray(competitionResult.civlId, pilotIds)),
      ),
  ]);
  return tracePilots(events, pilotIds, official, results);
}
