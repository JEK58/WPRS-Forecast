import { expect, it } from "bun:test";
import { sql } from "drizzle-orm";
import { fetchForecastStats } from "@/app/lib/forecast-stats";
import { db } from "@/server/db";
import { usage } from "@/server/db/schema";

it("counts scored requests in rolling windows and fills empty UTC days", async () => {
  const asOf = new Date("2026-01-03T12:00:00Z");
  await db.transaction(async (tx) => {
    await tx.execute(sql`set local time zone 'UTC'`);
    await tx.execute(
      sql`create temporary table "Usage" (like "Usage" including defaults) on commit drop`,
    );

    const empty = await fetchForecastStats(asOf, tx);
    expect(empty.totals).toEqual({
      last24Hours: 0,
      last7Days: 0,
      last30Days: 0,
      allTime: 0,
    });
    expect(empty.daily.map((day) => day.forecasts)).toEqual([
      0, 0, 0, 0, 0, 0, 0,
    ]);

    const compUrl = "https://airtribune.com/example";
    await tx.insert(usage).values([
      { compUrl, createdAt: "2026-01-03 12:00:00", wprs: 0 },
      { compUrl, createdAt: "2026-01-02 12:00:00", potentialWprs: 20 },
      {
        compUrl,
        createdAt: "2026-01-02 11:59:59.999",
        potentialWprs: 20,
        wprs: 10,
      },
      { compUrl, createdAt: "2025-12-28 00:00:00", wprs: 10 },
      { compUrl, createdAt: "2025-12-27 12:00:00", wprs: 10 },
      { compUrl, createdAt: "2025-12-27 11:59:59.999", wprs: 10 },
      { compUrl, createdAt: "2025-12-04 12:00:00", wprs: 10 },
      { compUrl, createdAt: "2025-12-04 11:59:59.999", wprs: 10 },
      { compUrl, createdAt: "2026-01-03 12:00:00.001", wprs: 10 },
      { compUrl, createdAt: "2026-01-03 08:00:00", error: "NO_URL", wprs: 10 },
      { compUrl, createdAt: "2026-01-03 08:00:00" },
    ]);

    const stats = await fetchForecastStats(asOf, tx);
    expect(stats.totals).toEqual({
      last24Hours: 2,
      last7Days: 5,
      last30Days: 7,
      allTime: 8,
    });
    expect(stats.daily).toEqual([
      { date: "2025-12-28", forecasts: 1 },
      { date: "2025-12-29", forecasts: 0 },
      { date: "2025-12-30", forecasts: 0 },
      { date: "2025-12-31", forecasts: 0 },
      { date: "2026-01-01", forecasts: 0 },
      { date: "2026-01-02", forecasts: 2 },
      { date: "2026-01-03", forecasts: 1 },
    ]);
  });
});
