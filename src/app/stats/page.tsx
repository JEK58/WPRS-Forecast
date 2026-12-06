import type { Metadata } from "next";
import { connection } from "next/server";
import {
  fetchCompetitionInsights,
  fetchPilotRosterInsights,
} from "@/app/lib/competition-insights-data";
import { fetchForecastStats } from "@/app/lib/forecast-stats";
import { PageContainer } from "@/components/layout/PageContainer";
import Box from "@/components/ui/Box";
import { isRosterPilotId } from "@/utils/competition-roster";
import { CompetitionInsights } from "./CompetitionInsights";
import { PilotRosterInsights } from "./PilotRosterInsights";

export const metadata: Metadata = {
  title: "Forecast activity | WPRS Forecast",
  robots: { index: false },
};

const numberFormat = new Intl.NumberFormat("en");
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function parsePilotId(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^\d{1,10}$/.test(value)) return;
  const id = Number(value);
  if (isRosterPilotId(id)) return id;
}

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{
    pilot?: string | string[];
    with?: string | string[];
  }>;
}) {
  await connection();
  const params = await searchParams;
  const pilot = parsePilotId(params.pilot);
  const partner = parsePilotId(params.with);
  const hasPartner = params.with !== undefined && params.with !== "";
  const invalid =
    (params.pilot !== undefined && !pilot) ||
    (hasPartner && (!pilot || !partner || pilot === partner));
  const pilotIds =
    pilot && !invalid ? (partner ? [pilot, partner] : [pilot]) : [];
  const [{ totals, daily }, insights, pilotEvents] = await Promise.all([
    fetchForecastStats(),
    fetchCompetitionInsights(),
    pilotIds.length ? fetchPilotRosterInsights(pilotIds) : undefined,
  ]);
  const periods = [
    { label: "Last 24 hours", count: totals.last24Hours },
    { label: "Last 7 days", count: totals.last7Days },
    { label: "Last 30 days", count: totals.last30Days },
    { label: "All time", count: totals.allTime },
  ];
  const peak = Math.max(1, ...daily.map((day) => day.forecasts));

  return (
    <PageContainer>
      <Box>
        <h2 className="text-2xl font-bold tracking-tight">Forecast activity</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Each request that produced a confirmed or potential WPRS score counts
          once. Repeat requests for a competition count separately.
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 border-t border-slate-300/70 pt-5 sm:grid-cols-4 dark:border-slate-600">
          {periods.map(({ label, count }) => (
            <div key={label}>
              <dt className="text-sm text-slate-600 dark:text-slate-300">
                {label}
              </dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {numberFormat.format(count)}
              </dd>
            </div>
          ))}
        </dl>
      </Box>
      <Box>
        <h3 className="text-lg font-semibold tracking-tight">
          Daily forecasts
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          The last seven calendar days in UTC, including today so far.
        </p>
        <dl className="mt-3 space-y-3">
          {daily.map(({ date, forecasts }) => (
            <div key={date} className="flex items-center gap-3 text-sm">
              <dt className="w-24 shrink-0 font-medium">
                <time dateTime={date}>{dateFormat.format(new Date(date))}</time>
              </dt>
              <dd className="flex min-w-0 flex-1 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                >
                  <span
                    className="block h-full rounded-full bg-green-700 dark:bg-green-400"
                    style={{ width: `${(forecasts / peak) * 100}%` }}
                  />
                </span>
                <span className="min-w-8 text-right font-semibold tabular-nums">
                  {numberFormat.format(forecasts)}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </Box>
      <CompetitionInsights insights={insights} />
      <PilotRosterInsights
        insights={insights}
        pilot={pilot}
        partner={partner}
        invalid={invalid}
        events={pilotEvents}
      />
    </PageContainer>
  );
}
