import { getCompetitionMonthStart } from "@/utils/competition-dates";
import { isRosterPilotId } from "@/utils/competition-roster";
import { normalizeName } from "@/utils/normalize-name";

const DAY_MS = 86_400_000;
export const SNAPSHOT_DAYS = 120;
const LEAD_TIMES = [7, 14, 30];

type Snapshot = {
  capturedAt: number;
  startDate: string | null;
  endDate: string | null;
  title: string | null;
  wprs: number | null;
  potential: number | null;
  roster: unknown;
  rankedRegistered: unknown;
  rankedConfirmed: unknown;
};

type Roster = {
  registered: Set<number>;
  confirmed: Set<number>;
};

type Event = {
  key: string;
  title: string;
  start: string;
  end: string;
  snapshots: Snapshot[];
};

function eventKey(title: string, start: string, end: string) {
  const name = normalizeName(title).toLowerCase().trim().replace(/\s+/g, " ");
  return JSON.stringify([name, start, end]);
}

export function groupSnapshots(snapshots: Snapshot[]) {
  const events = new Map<string, Event>();

  for (const snapshot of snapshots) {
    const title = snapshot.title?.trim();
    const start = snapshot.startDate?.slice(0, 10);
    const end = snapshot.endDate?.slice(0, 10);
    if (!title || !start || !end || start > end) continue;

    const key = eventKey(title, start, end);
    const existing = events.get(key);
    if (existing) existing.snapshots.push(snapshot);
    else events.set(key, { key, title, start, end, snapshots: [snapshot] });
  }

  return Array.from(events.values()).map((event) => {
    event.snapshots.sort((a, b) => a.capturedAt - b.capturedAt);
    return event;
  });
}

function hasScore(snapshot: Snapshot) {
  return Number.isFinite(snapshot.wprs) || Number.isFinite(snapshot.potential);
}

function readRoster(value: unknown): Roster | undefined {
  if (!value || typeof value !== "object") return;
  const { registered, confirmed } = value as Record<string, unknown>;
  if (!Array.isArray(registered) || !Array.isArray(confirmed)) return;
  const confirmedIds = new Set(confirmed.filter(isRosterPilotId));
  return {
    registered: new Set([
      ...registered.filter(isRosterPilotId),
      ...confirmedIds,
    ]),
    confirmed: confirmedIds,
  };
}

export function summarizeCompetitions(events: Event[], now: Date) {
  const today = now.toISOString().slice(0, 10);
  const weekStart = now.getTime() - 7 * DAY_MS;
  const previousWeekStart = weekStart - 7 * DAY_MS;
  const monthStart = getCompetitionMonthStart(now).getTime();
  const monthlyEvents = [];
  const attention = [];
  const movers = [];
  const gaps = [];
  const upcomingEntries = new Map<number, number>();
  const upcomingConfirmed = new Map<number, number>();
  const transitions = {
    events: 0,
    confirmed: 0,
    stillRegistered: 0,
    absent: 0,
  };

  for (const { key, title, start, snapshots } of events) {
    const event = { key, title, start };
    const scored = snapshots.filter(hasScore);
    const monthlyRequests = scored.filter(
      (sample) => sample.capturedAt >= monthStart,
    ).length;
    if (monthlyRequests)
      monthlyEvents.push({ ...event, requests: monthlyRequests });

    const fullRosters = snapshots.flatMap(
      ({ roster }) => readRoster(roster) ?? [],
    );
    const firstRoster = fullRosters[0];
    const latestRoster = fullRosters.at(-1);
    if (fullRosters.length >= 2 && firstRoster && latestRoster) {
      const initiallyUnconfirmed = [...firstRoster.registered].filter(
        (id) => !firstRoster.confirmed.has(id),
      );
      if (initiallyUnconfirmed.length) transitions.events++;
      for (const id of initiallyUnconfirmed) {
        if (latestRoster.confirmed.has(id)) transitions.confirmed++;
        else if (latestRoster.registered.has(id)) transitions.stillRegistered++;
        else transitions.absent++;
      }
    }

    if (start < today) continue;
    for (const id of latestRoster?.registered ?? []) {
      upcomingEntries.set(id, (upcomingEntries.get(id) ?? 0) + 1);
    }
    for (const id of latestRoster?.confirmed ?? []) {
      upcomingConfirmed.set(id, (upcomingConfirmed.get(id) ?? 0) + 1);
    }

    const current = scored.filter((sample) => sample.capturedAt >= weekStart);
    const previous = scored.filter(
      (sample) =>
        sample.capturedAt >= previousWeekStart && sample.capturedAt < weekStart,
    ).length;
    const increase = current.length - previous;
    if (increase > 0)
      attention.push({ ...event, current: current.length, previous, increase });

    const first = current[0];
    const latest = current.at(-1);
    if (!first || !latest) continue;
    if (finiteScore(first.wprs) && finiteScore(latest.wprs)) {
      const change = Math.round((latest.wprs - first.wprs) * 10) / 10;
      const firstConfirmed = readRoster(first.roster)?.confirmed.size;
      const latestConfirmed = readRoster(latest.roster)?.confirmed.size;
      if (change)
        movers.push({
          ...event,
          from: first.wprs,
          to: latest.wprs,
          change,
          confirmedChange:
            firstConfirmed === undefined || latestConfirmed === undefined
              ? null
              : latestConfirmed - firstConfirmed,
        });
    }
    if (finiteScore(latest.wprs) && finiteScore(latest.potential)) {
      const gap = Math.round((latest.potential - latest.wprs) * 10) / 10;
      if (gap > 0)
        gaps.push({
          ...event,
          confirmed: latest.wprs,
          potential: latest.potential,
          gap,
        });
    }
  }

  const count = monthlyEvents.length;
  return {
    month: {
      count,
      average: count
        ? monthlyEvents.reduce((sum, { requests }) => sum + requests, 0) / count
        : 0,
      events: monthlyEvents.sort(
        (a, b) => b.requests - a.requests || a.title.localeCompare(b.title),
      ),
    },
    attention: attention
      .sort((a, b) => b.increase - a.increase || b.current - a.current)
      .slice(0, 5),
    movers: movers
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
      .slice(0, 5),
    gaps: gaps.sort((a, b) => b.gap - a.gap).slice(0, 5),
    transitions,
    overlap: {
      registered: [...upcomingEntries.values()].filter((n) => n > 1).length,
      confirmed: [...upcomingConfirmed.values()].filter((n) => n > 1).length,
    },
  };
}

function finiteScore(value: number | null): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

type OfficialEvent = {
  id: number;
  title: string;
  start: string;
  end: string;
  tasks: number;
  score: number;
};

function matchOfficialEvents(officialEvents: OfficialEvent[]) {
  const matches = new Map<string, OfficialEvent | null>();
  for (const result of officialEvents) {
    const key = eventKey(result.title, result.start, result.end);
    matches.set(key, matches.has(key) ? null : result);
  }
  return matches;
}

export function summarizeAccuracy(
  events: Event[],
  official: OfficialEvent[],
  now: Date,
) {
  const matches = matchOfficialEvents(official);
  const today = now.toISOString().slice(0, 10);
  const results = LEAD_TIMES.map((maxDays, index) => ({
    minDays: (LEAD_TIMES[index - 1] ?? 0) + 1,
    maxDays,
    errors: [] as number[],
  }));
  for (const event of events) {
    const actual = matches.get(event.key);
    if (
      !actual ||
      actual.end >= today ||
      actual.tasks < 3 ||
      !finiteScore(actual.score)
    )
      continue;
    const startTime = Date.parse(event.start);

    for (const band of results) {
      for (let i = event.snapshots.length - 1; i >= 0; i--) {
        const snapshot = event.snapshots[i];
        if (!snapshot || !finiteScore(snapshot.wprs)) continue;
        const leadDays = (startTime - snapshot.capturedAt) / DAY_MS;
        if (leadDays <= band.minDays - 1 || leadDays > band.maxDays) continue;
        band.errors.push(Math.abs(snapshot.wprs - actual.score));
        break;
      }
    }
  }

  return results.map(({ minDays, maxDays, errors }) => {
    errors.sort((a, b) => a - b);
    const middle = Math.floor(errors.length / 2);
    const upper = errors[middle];
    const median =
      upper === undefined
        ? null
        : (upper + (errors[Math.ceil(errors.length / 2) - 1] ?? upper)) / 2;
    return { minDays, maxDays, sampleSize: errors.length, median };
  });
}

export function tracePilots(
  events: Event[],
  pilotIds: number[],
  official: OfficialEvent[],
  resultEntries: { eventId: number; pilotId: number }[],
) {
  const matches = matchOfficialEvents(official);
  const recordedResults = new Set(
    resultEntries.map(({ eventId, pilotId }) => `${eventId}:${pilotId}`),
  );
  const allEvents = new Map(events.map((event) => [event.key, event]));
  for (const [key, result] of matches) {
    if (result && !allEvents.has(key)) {
      allEvents.set(key, {
        key,
        title: result.title,
        start: result.start,
        end: result.end,
        snapshots: [],
      });
    }
  }
  return [...allEvents.values()]
    .flatMap(({ key, title, start, snapshots }) => {
      const rosters = snapshots.flatMap((sample) => {
        const current = readRoster(sample.roster);
        if (current)
          return [
            { ...current, rankedOnly: false, capturedAt: sample.capturedAt },
          ];
        const legacy = readRoster({
          registered: sample.rankedRegistered,
          confirmed: sample.rankedConfirmed,
        });
        return legacy
          ? [{ ...legacy, rankedOnly: true, capturedAt: sample.capturedAt }]
          : [];
      });
      const latest = rosters.at(-1);
      const actual = matches.get(key);
      const statuses = pilotIds.map((id) => {
        const first = rosters.find((roster) => roster.registered.has(id));
        const latestStatus = latest?.confirmed.has(id)
          ? "Confirmed"
          : latest?.registered.has(id)
            ? "Registered"
            : null;
        return {
          id,
          first: first
            ? first.confirmed.has(id)
              ? "Confirmed"
              : "Registered"
            : null,
          latest: latestStatus,
          inResults: actual ? recordedResults.has(`${actual.id}:${id}`) : false,
        };
      });

      if (!statuses.some(({ first, inResults }) => first || inResults))
        return [];
      return [
        {
          key,
          title,
          start,
          lastSeenAt: latest?.capturedAt,
          rankedOnly: latest?.rankedOnly ?? false,
          registeredTogether:
            pilotIds.length === 2 &&
            rosters.some((roster) =>
              pilotIds.every((id) => roster.registered.has(id)),
            ),
          together:
            pilotIds.length === 2 &&
            rosters.some((roster) =>
              pilotIds.every((id) => roster.confirmed.has(id)),
            ),
          statuses,
        },
      ];
    })
    .sort((a, b) => b.start.localeCompare(a.start));
}
