import { and, count, gte, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { usage } from "@/server/db/schema";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function fetchForecastStats(
  asOf = new Date(),
  database: Pick<typeof db, "select"> = db,
) {
  const daysAgo = (days: number) =>
    new Date(asOf.getTime() - days * DAY_MS).toISOString();
  const countSince = (days: number) =>
    sql`count(*) filter (where ${usage.createdAt} >= ${daysAgo(days)}::timestamptz)`.mapWith(
      Number,
    );

  // A request is logged before validation. Only a recorded score proves it produced a forecast.
  const scored = and(
    isNull(usage.error),
    or(isNotNull(usage.wprs), isNotNull(usage.potentialWprs)),
    lte(usage.createdAt, sql`${asOf.toISOString()}::timestamptz`),
  );
  const dates = Array.from({ length: 7 }, (_, i) =>
    daysAgo(6 - i).slice(0, 10),
  );
  const firstMidnight = `${dates[0]}T00:00:00Z`;
  const utcDate = sql<string>`to_char(${usage.createdAt}::timestamptz at time zone 'UTC', 'YYYY-MM-DD')`;

  const dailyCounts = database
    .select({ date: utcDate.as("date"), forecasts: count().as("forecasts") })
    .from(usage)
    .where(
      and(scored, gte(usage.createdAt, sql`${firstMidnight}::timestamptz`)),
    )
    .groupBy(utcDate)
    .as("daily_counts");

  // Both aggregates must see the same snapshot as requests receive their scores.
  const [stats] = await database
    .select({
      last24Hours: countSince(1),
      last7Days: countSince(7),
      last30Days: countSince(30),
      allTime: count(),
      daily: sql<{ date: string; forecasts: number }[]>`(
        select coalesce(json_agg(daily_counts), '[]'::json)
        from ${dailyCounts}
      )`,
    })
    .from(usage)
    .where(scored);
  if (!stats) throw new Error("Missing forecast totals");

  const { daily, ...totals } = stats;
  const countsByDate = new Map(
    daily.map(({ date, forecasts }) => [date, forecasts]),
  );
  return {
    totals,
    daily: dates.map((date) => ({
      date,
      forecasts: countsByDate.get(date) ?? 0,
    })),
  };
}
