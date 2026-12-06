import type {
  fetchCompetitionInsights,
  fetchPilotRosterInsights,
} from "@/app/lib/competition-insights-data";
import { SNAPSHOT_DAYS } from "@/app/lib/competition-insights";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import Box from "@/components/ui/Box";

type Insights = Awaited<ReturnType<typeof fetchCompetitionInsights>>;
type PilotEvents = Awaited<ReturnType<typeof fetchPilotRosterInsights>>;
const number = new Intl.NumberFormat("en");
const date = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function PilotRosterInsights({
  insights,
  pilot,
  partner,
  invalid,
  events,
}: {
  insights: Insights;
  pilot: number | undefined;
  partner: number | undefined;
  invalid: boolean;
  events: PilotEvents | undefined;
}) {
  const { transitions, overlap } = insights;
  const initial =
    transitions.confirmed + transitions.stillRegistered + transitions.absent;
  const together = events?.filter((event) => event.together).length ?? 0;
  const sharedRosters =
    events?.filter((event) => event.registeredTogether).length ?? 0;
  const sharedResults =
    events?.filter(({ statuses }) =>
      statuses.every((status) => status.inResults),
    ).length ?? 0;

  return (
    <div id="pilot-rosters" className="scroll-mt-4">
      <Box>
        <h3 className="text-xl font-semibold tracking-tight">Pilot rosters</h3>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Based on roster snapshots captured when someone ran a forecast in the
          past {SNAPSHOT_DAYS} days.
        </p>
        <h4 className="mt-3 font-semibold">
          From registration to confirmation
        </h4>
        {initial > 0 ? (
          <>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {number.format(initial)} initially unconfirmed{" "}
              {initial === 1 ? "entry" : "entries"} across{" "}
              {number.format(transitions.events)}{" "}
              {transitions.events === 1 ? "competition" : "competitions"}, from
              the first to the latest snapshot containing all available CIVL
              IDs.
            </p>
            <dl className="grid gap-3 border-b border-slate-300/70 pb-4 text-sm sm:grid-cols-3 dark:border-slate-600">
              {(
                [
                  ["Confirmed later", transitions.confirmed],
                  ["Still registered only", transitions.stillRegistered],
                  ["Absent from latest roster", transitions.absent],
                ] as const
              ).map(([label, count]) => (
                <div
                  key={label}
                  className="flex items-baseline justify-between gap-2 sm:block"
                >
                  <dt className="text-slate-600 dark:text-slate-300">
                    {label}
                  </dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {number.format(count)}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            This comparison needs two snapshots with all available CIVL IDs and
            at least one initially unconfirmed entry.
          </p>
        )}
        <h4 className="mt-3 font-semibold">Across upcoming competitions</h4>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Based on the latest snapshot containing all available CIVL IDs for
          each event.
        </p>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div className="flex items-baseline justify-between gap-2 sm:block">
            <dt className="text-slate-600 dark:text-slate-300">
              Pilots on two or more rosters
            </dt>
            <dd className="text-lg font-semibold tabular-nums">
              {number.format(overlap.registered)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-2 sm:block">
            <dt className="text-slate-600 dark:text-slate-300">
              Pilots confirmed on two or more
            </dt>
            <dd className="text-lg font-semibold tabular-nums">
              {number.format(overlap.confirmed)}
            </dd>
          </div>
        </dl>
        <section className="mt-3 border-t border-slate-300/70 pt-4 dark:border-slate-600">
          <h4 className="font-semibold">Look up or compare CIVL IDs</h4>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            See the first and latest recorded status for a pilot and whether
            their ID appears in imported CIVL results. Add a second ID to find
            shared events.
          </p>
          <form
            action="/stats#pilot-rosters"
            className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
          >
            <label className="min-w-0 text-sm font-medium">
              CIVL ID
              <Input
                key={pilot}
                className="mt-1"
                name="pilot"
                defaultValue={pilot}
                inputMode="numeric"
                pattern="[0-9]+"
                maxLength={10}
                required
              />
            </label>
            <label className="min-w-0 text-sm font-medium">
              Second CIVL ID (optional)
              <Input
                key={partner}
                className="mt-1"
                name="with"
                defaultValue={partner}
                inputMode="numeric"
                pattern="[0-9]+"
                maxLength={10}
              />
            </label>
            <Button type="submit" className="h-10">
              Find events
            </Button>
          </form>

          {invalid && (
            <p
              role="alert"
              className="mt-3 text-sm text-red-700 dark:text-red-300"
            >
              Enter a valid CIVL ID or two different CIVL IDs.
            </p>
          )}
          {events?.length === 0 && (
            <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">
              No recorded events for the IDs entered in this period.
            </p>
          )}
          {events && events.length > 0 && (
            <>
              {partner && (
                <p className="mt-4 text-sm font-medium">
                  Shared rosters in {number.format(sharedRosters)}{" "}
                  {sharedRosters === 1 ? "competition" : "competitions"}·
                  Confirmed together in {number.format(together)} · Both in
                  imported results for {number.format(sharedResults)}{" "}
                  {sharedResults === 1 ? "competition" : "competitions"}
                </p>
              )}
              <ul className="mt-4 divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
                {events.map((event) => (
                  <li key={event.key} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <p className="font-semibold wrap-break-word">
                        {event.title}
                      </p>
                      <time
                        className="text-slate-600 dark:text-slate-300"
                        dateTime={event.start}
                      >
                        {date.format(new Date(event.start))}
                      </time>
                    </div>
                    {event.lastSeenAt !== undefined && (
                      <p className="text-slate-600 dark:text-slate-300">
                        Latest roster{" "}
                        <time
                          dateTime={new Date(event.lastSeenAt).toISOString()}
                        >
                          {date.format(new Date(event.lastSeenAt))}
                        </time>
                        {event.rankedOnly && " · Ranked pilots only"}
                      </p>
                    )}
                    <dl className="space-y-1">
                      {event.statuses.map(
                        ({ id, first, latest, inResults }) => (
                          <div
                            key={id}
                            className="flex flex-wrap gap-x-4 gap-y-1"
                          >
                            <dt className="font-medium tabular-nums">
                              CIVL {id}
                            </dt>
                            <dd className="text-slate-700 dark:text-slate-300">
                              {first && latest && first !== latest
                                ? `${first} → ${latest.toLowerCase()}`
                                : latest}
                              {first &&
                                !latest &&
                                (event.rankedOnly
                                  ? `${first} earlier · outside latest ranked roster`
                                  : `${first} earlier · absent from latest roster`)}
                              {inResults && (
                                <span className="font-medium">
                                  {" "}
                                  {first ? "· " : ""}In official results
                                </span>
                              )}
                              {!first && !inResults && "No entry recorded"}
                            </dd>
                          </div>
                        ),
                      )}
                    </dl>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </Box>
    </div>
  );
}
