import { describe, expect, it } from "bun:test";
import {
  groupSnapshots,
  summarizeAccuracy,
  summarizeCompetitions,
  tracePilots,
} from "@/app/lib/competition-insights";
import { getRosterIds } from "@/utils/competition-roster";

type Snapshot = Parameters<typeof groupSnapshots>[0][number];
const now = new Date("2026-01-20T12:00:00Z");
const makeSnapshot = (
  at: string,
  changes: Partial<Snapshot> = {},
): Snapshot => ({
  capturedAt: Date.parse(at),
  title: "Open Cup",
  startDate: "2026-01-25",
  endDate: "2026-01-28",
  wprs: 30,
  potential: 60,
  roster: null,
  rankedRegistered: null,
  rankedConfirmed: null,
  ...changes,
});

describe("competition insights", () => {
  it("counts recent demand, score changes and pilot transitions across dated events", () => {
    const events = groupSnapshots([
      makeSnapshot("2026-01-19T13:00:00Z", {
        title: "open   CUP",
        wprs: 45,
        roster: { registered: [1, 2, 4], confirmed: [1, 4] },
      }),
      makeSnapshot("2026-01-07T13:00:00Z"),
      makeSnapshot("2026-01-14T13:00:00Z", {
        roster: { registered: [1, 1, 2, 3, 99999], confirmed: [] },
      }),
      makeSnapshot("2026-01-19T13:00:00Z", {
        startDate: "2026-01-30",
        endDate: "2026-02-01",
        roster: { registered: [1, 2, 99999], confirmed: [1, 99999] },
      }),
    ]);

    const stats = summarizeCompetitions(events, now);
    expect(stats.month).toMatchObject({ count: 2, average: 2 });
    expect(stats.month.events.map(({ requests }) => requests)).toEqual([3, 1]);
    expect(
      stats.attention.map(({ current, previous }) => [current, previous]),
    ).toEqual([
      [2, 1],
      [1, 0],
    ]);
    expect(stats.movers).toHaveLength(1);
    expect(stats.movers[0]).toMatchObject({
      from: 30,
      to: 45,
      change: 15,
      confirmedChange: 2,
    });
    expect(stats.gaps[0]?.gap).toBe(30);
    expect(stats.transitions).toEqual({
      events: 1,
      confirmed: 1,
      stillRegistered: 1,
      absent: 1,
    });
    expect(stats.overlap).toEqual({ registered: 2, confirmed: 1 });
  });

  it("uses the last pre-event sample per lead-time band and requires a three-task match", () => {
    const start = "2026-01-18";
    const end = "2026-01-19";
    const events = groupSnapshots([
      makeSnapshot("2026-01-12T00:00:00Z", {
        startDate: start,
        endDate: end,
        title: "Öpen Cup",
        wprs: 39,
      }),
      makeSnapshot("2026-01-15T12:00:00Z", {
        startDate: start,
        endDate: end,
        wprs: 42,
      }),
      makeSnapshot("2026-01-08T00:00:00Z", {
        startDate: start,
        endDate: end,
        wprs: 48,
      }),
      makeSnapshot("2026-01-18T12:00:00Z", {
        startDate: start,
        endDate: end,
        wprs: 99,
      }),
      makeSnapshot("2026-01-15T12:00:00Z", {
        startDate: start,
        endDate: end,
        title: "Sprint",
        wprs: 60,
      }),
    ]);
    const actual = {
      id: 1,
      title: "Open Cup",
      start,
      end,
      tasks: 3,
      score: 50,
    };
    const official = [actual, { ...actual, id: 2, title: "Sprint", tasks: 2 }];

    expect(summarizeAccuracy(events, official, now)).toEqual([
      { minDays: 1, maxDays: 7, sampleSize: 1, median: 8 },
      { minDays: 8, maxDays: 14, sampleSize: 1, median: 2 },
      { minDays: 15, maxDays: 30, sampleSize: 0, median: null },
    ]);
    expect(
      summarizeAccuracy(events, [...official, { ...actual, id: 3 }], now)[0]
        ?.sampleSize,
    ).toBe(0);
  });

  it("uses ranked history, compares confirmation in the same snapshot and includes official-only events", () => {
    const events = groupSnapshots([
      makeSnapshot("2026-01-15T12:00:00Z", {
        rankedRegistered: [1, 2],
        rankedConfirmed: [2],
      }),
      makeSnapshot("2026-01-16T12:00:00Z", {
        roster: { registered: [1, 2], confirmed: [1, 2] },
      }),
      makeSnapshot("2026-01-17T12:00:00Z", {
        roster: { registered: [1], confirmed: [1] },
      }),
    ]);
    const trace = tracePilots(
      events,
      [1, 2],
      [
        {
          id: 3,
          title: "Hill Open",
          start: "2026-01-12",
          end: "2026-01-14",
          tasks: 2,
          score: 24,
        },
      ],
      [
        { eventId: 3, pilotId: 1 },
        { eventId: 3, pilotId: 2 },
      ],
    );

    expect(trace).toHaveLength(2);
    expect(trace[0]).toMatchObject({
      together: true,
      registeredTogether: true,
      rankedOnly: false,
      statuses: [
        { id: 1, first: "Registered", latest: "Confirmed", inResults: false },
        { id: 2, first: "Confirmed", latest: null, inResults: false },
      ],
    });
    expect(trace[1]?.statuses.every(({ inResults }) => inResults)).toBe(true);
  });
});

it("stores unique identified active entrants, with no-shows outside the confirmed field", () => {
  expect(
    getRosterIds([
      { civlID: 1, confirmed: true },
      { civlID: 1 },
      { civlID: 2 },
      { civlID: 3, status: "Late Cancelled" },
      { civlID: 4, confirmed: true, noShow: true },
      { civlID: 99999, confirmed: true },
      { civlID: 0 },
    ]),
  ).toEqual({ registered: [1, 2, 4], confirmed: [1] });
});
