import type { ReactNode } from "react";
import type { fetchCompetitionInsights } from "@/app/lib/competition-insights-data";
import Box from "@/components/ui/Box";

type Insights = Awaited<ReturnType<typeof fetchCompetitionInsights>>;

const integer = new Intl.NumberFormat("en");
const decimal = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const changeFormat = new Intl.NumberFormat("en", {
  signDisplay: "exceptZero",
  maximumFractionDigits: 1,
});
const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function CompetitionInsights({ insights }: { insights: Insights }) {
  const { month, attention, movers, gaps } = insights;
  return (
    <Box>
      <h3 className="text-xl font-semibold tracking-tight">
        Competition trends
      </h3>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {month.count > 0
          ? `This month in UTC, ${integer.format(month.count)} distinct ${month.count === 1 ? "competition was" : "competitions were"} forecast, averaging ${decimal.format(month.average)} requests per event.`
          : "No recorded competition forecasts this month in UTC."}{" "}
        Trends below cover competitions starting today or later and refresh
        about every five minutes.
      </p>
      {month.events.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="w-fit cursor-pointer rounded-sm font-medium text-teal-800 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-teal-200">
            Requests by competition this month
          </summary>
          <ul className="mt-2 divide-y divide-slate-200/80 dark:divide-slate-700">
            {month.events.map(({ key, title, start, requests }) => (
              <li
                key={key}
                className="flex items-baseline justify-between gap-3 py-2"
              >
                <span className="min-w-0 wrap-break-word">
                  {title}
                  {" · "}
                  <time
                    className="text-slate-600 dark:text-slate-300"
                    dateTime={start}
                  >
                    {shortDate.format(new Date(start))}
                  </time>
                </span>
                <span className="shrink-0 font-medium tabular-nums">
                  {integer.format(requests)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-4 space-y-6">
        <TrendList
          heading="Competitions gaining attention"
          description="Scored requests in the past seven days compared with the previous seven."
          empty="No upcoming competitions gained requests over the previous week."
          rows={attention.map((event) => ({
            ...event,
            detail: `${integer.format(event.previous)} → ${integer.format(event.current)} requests`,
            value: changeFormat.format(event.increase),
          }))}
        />
        <TrendList
          heading="Biggest WPRS movers"
          description="Change from the first to the latest scored request in the past seven days, using the confirmed field."
          empty="No changes in confirmed WPRS across the past seven days."
          rows={movers.map((event) => ({
            ...event,
            detail: (
              <>
                {decimal.format(event.from)} → {decimal.format(event.to)} WPRS
                {event.confirmedChange !== null
                  ? ` · ${changeFormat.format(event.confirmedChange)} confirmed IDs`
                  : ""}
              </>
            ),
            value: changeFormat.format(event.change),
          }))}
        />
        <TrendList
          heading="Confirmed vs. potential"
          description="Largest gaps between confirmed and potential WPRS in each event’s latest forecast from the past seven days."
          empty="No positive gaps in the latest forecasts from the past seven days."
          rows={gaps.map((event) => ({
            ...event,
            detail: `${decimal.format(event.confirmed)} confirmed · ${decimal.format(event.potential)} potential`,
            value: `${decimal.format(event.gap)} pts`,
          }))}
        />
      </div>
    </Box>
  );
}

function TrendList({
  heading,
  description,
  empty,
  rows,
}: {
  heading: string;
  description: string;
  empty: string;
  rows: {
    key: string;
    title: string;
    start: string;
    detail: ReactNode;
    value: string;
  }[];
}) {
  return (
    <section className="border-t border-slate-300/70 pt-4 dark:border-slate-600">
      <h4 className="font-semibold">{heading}</h4>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {description}
      </p>
      {rows.length ? (
        <ul className="mt-2 divide-y divide-slate-200/80 dark:divide-slate-700">
          {rows.map(({ key, title, start, detail, value }) => (
            <li
              key={key}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-2.5 text-sm"
            >
              <div>
                <p className="font-medium wrap-break-word">{title}</p>
                <p className="text-slate-600 dark:text-slate-300">
                  <time dateTime={start}>
                    {shortDate.format(new Date(start))}
                  </time>
                  {" · "}
                  {detail}
                </p>
              </div>
              <span className="font-semibold text-teal-800 tabular-nums dark:text-teal-200">
                {value}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {empty}
        </p>
      )}
    </section>
  );
}
