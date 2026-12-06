import { db } from "@/server/db";
import {
  desc,
  eq,
  gt,
  gte,
  lte,
  isNotNull,
  and,
  isNull,
  sql,
} from "drizzle-orm";
import { compRanking, usage } from "@/server/db/schema";
import { z } from "zod";
import { sanitizeUrl } from "@braintree/sanitize-url";
import { isValidUrl } from "@/utils/check-valid-url";
import { type GetForecastError, getForecast } from "@/utils/get-forecast";
import { type Forecast } from "@/types/common";
import * as Sentry from "@sentry/nextjs";
import { cookies } from "next/headers";
import { getCompetitionMonthStart } from "@/utils/competition-dates";
import { getRosterIds } from "@/utils/competition-roster";

const PILOT_COOKIE_NAME = "wprs_selected_pilot";
const MAX_CIVL_ID = 10_000_000;

export const fetchHistory = async () => {
  const MAX_DAYS_AGO = 120;

  try {
    const searchDateDaysAgo = new Date();
    searchDateDaysAgo.setDate(searchDateDaysAgo.getDate() - MAX_DAYS_AGO);

    const compsInRanking = await db
      .select({
        name: compRanking.name,
        winnerScore: compRanking.winnerScore,
        tasks: compRanking.tasks,
      })
      .from(compRanking)
      .where(gt(compRanking.resultsUpdated, searchDateDaysAgo.toISOString()));

    const compByName = new Map(
      compsInRanking.map((comp) => [comp.name.trim().toLowerCase(), comp]),
    );

    const data = await db
      .select({
        wprs: usage.wprs,
        id: usage.id,
        compTitle: usage.compTitle,
        createdAt: usage.createdAt,
      })
      .from(usage)
      .orderBy(desc(usage.createdAt))
      .where(
        and(
          isNotNull(usage.potentialWprs),
          isNotNull(usage.wprs),
          gt(usage.createdAt, searchDateDaysAgo.toISOString()),
        ),
      );

    const seenCompNames = new Set<string>();
    const history = [];
    for (const item of data) {
      if (!item.compTitle) continue;
      const key = item.compTitle.trim().toLowerCase();
      if (seenCompNames.has(key)) continue;

      const rankingEntry = compByName.get(key);
      if (!rankingEntry) continue;

      seenCompNames.add(key);
      history.push({
        ...item,
        createdAt: new Date(item.createdAt).getTime(),
        actualWprs: rankingEntry.winnerScore,
        tasks: rankingEntry.tasks,
      });
    }

    return history;
  } catch (error) {
    console.log("Error fetching history");
    console.log(error);
    Sentry.captureException(error);

    return [];
  }
};

type Error = { error: "NO_URL" | "SOMETHING_WENT_WRONG" };

type PilotCookiePayload = {
  id?: unknown;
  name?: unknown;
};

async function getPilotIdentityFromCookie() {
  try {
    const cookieStore = await cookies();
    const rawCookie = cookieStore.get(PILOT_COOKIE_NAME)?.value;

    if (!rawCookie) return {};

    const parsed = JSON.parse(decodeURIComponent(rawCookie)) as
      | PilotCookiePayload
      | null;
    if (!parsed) return {};

    const parsedId = parsed.id;
    const civlId =
      typeof parsedId === "number" &&
      Number.isInteger(parsedId) &&
      parsedId > 0 &&
      parsedId < MAX_CIVL_ID
        ? parsedId
        : undefined;

    const parsedName =
      typeof parsed.name === "string" ? parsed.name.trim() : undefined;
    const civlName = parsedName ? parsedName.slice(0, 120) : undefined;

    return { civlId, civlName };
  } catch {
    return {};
  }
}

async function markUsageWithError(queryID: string | undefined, error: string) {
  if (!queryID) return;

  try {
    await db.update(usage).set({ error }).where(eq(usage.id, queryID));
  } catch (dbError) {
    console.error("Error updating usage");
    console.log(dbError);
    Sentry.captureException(dbError);
  }
}

export async function fetchForecastData(
  url?: string,
): Promise<Forecast | GetForecastError | Error> {
  const submittedUrl = typeof url === "string" ? url : "";
  const { civlId, civlName } = await getPilotIdentityFromCookie();

  let queryID: string | undefined = undefined;
  try {
    const res = await db
      .insert(usage)
      .values({ compUrl: submittedUrl, civlId, civlName })
      .returning({ id: usage.id });

    queryID = res[0]?.id;
  } catch (error) {
    console.error("Error inserting usage");
    console.log(error);
    Sentry.captureException(error);
  }

  const urlSchema = z.object({ url: z.string().url() });
  const val = urlSchema.safeParse({ url });

  if (!val.success) {
    await markUsageWithError(queryID, "NO_URL");
    return { error: "NO_URL" };
  }

  // Airtribune creates some funny deep nested links that bots like to follow - ignore them
  if (
    val.data.url.includes("blog/blog/") ||
    val.data.url.includes("info/info/")
  ) {
    console.log("🤖 Bot detected:", url);
    await markUsageWithError(queryID, "NO_URL");
    return { error: "NO_URL" };
  }

  const sanitizedUrl = sanitizeUrl(val.data.url);

  if (!isValidUrl(sanitizedUrl)) {
    await markUsageWithError(queryID, "NO_URL");
    return { error: "NO_URL" };
  }

  // Calculate WPRS and measure processing time
  const startTime = performance.now();

  const forecast = await getForecast(val.data.url);

  const endTime = performance.now();
  const processingTime = +((endTime - startTime) / 1000).toFixed(2);

  if ("error" in forecast) {
    try {
      if (queryID) {
        await db
          .update(usage)
          .set({ error: forecast.error, processingTime })
          .where(eq(usage.id, queryID));
      }
    } catch (error) {
      console.error("Error updating usage");
      console.log(error);
      Sentry.captureException(error);
    }

    return forecast;
  }

  try {
    const wprs = forecast?.confirmed?.WPRS?.[0]?.Ta3;
    const potentialWprs = forecast.all?.WPRS?.[0]?.Ta3;
    const compTitle = forecast?.compTitle?.trim();
    if (queryID) {
      await db
        .update(usage)
        .set({
          wprs,
          compTitle,
          pilotsUrl: forecast?.pilotsUrl,
          processingTime,
          potentialWprs,
          startDate: forecast?.compDate?.startDate?.toISOString(),
          endDate: forecast?.compDate?.endDate?.toISOString(),
          meta: {
            ...forecast?.meta,
            confirmed: forecast?.confirmed?.pilots?.map((pilot) => pilot.id),
            registered: forecast?.all?.pilots?.map((pilot) => pilot.id),
            roster: forecast.registeredPilots
              ? getRosterIds(forecast.registeredPilots)
              : undefined,
          },
        })
        .where(eq(usage.id, queryID));
    }
  } catch (error) {
    console.error("Error updating usage");
    console.log(error);
    Sentry.captureException(error);
  }

  return forecast;
}

export async function fetchRecentQueries() {
  const MAX_RECENT_ROWS = 500;
  const MAX_UNIQUE_QUERIES = 50;

  const res = await db
    .select()
    .from(usage)
    .where(
      and(
        isNotNull(usage.potentialWprs),
        isNull(usage.error),
        gt(usage.createdAt, sql`NOW() - INTERVAL '10 days'`),
        // Unknown dates must not let old events back into the forecast list.
        gte(usage.endDate, getCompetitionMonthStart().toISOString()),
        lte(usage.startDate, usage.endDate),
      ),
    )
    .orderBy(desc(usage.createdAt))
    .limit(MAX_RECENT_ROWS)
    .execute();

  const uniqueCompKeys = new Set<string>();
  const comps = [];

  for (const { createdAt, startDate, endDate, ...rest } of res) {
    const key = (rest.compTitle ?? rest.compUrl).trim().toLowerCase();
    if (uniqueCompKeys.has(key)) continue;
    uniqueCompKeys.add(key);

    const now = new Date();
    const timeDiff = now.getTime() - new Date(createdAt).getTime(); // in milliseconds

    // Calculate time differences in hours and days
    const hoursDiff = Math.floor(timeDiff / (1000 * 60 * 60));

    // Time till comp start
    let daysTillCompStart: number | null = null;
    let daysSinceCompEnd: number | null = null;
    if (startDate != null) {
      const diffInMilliseconds = new Date(startDate).getTime() - now.getTime();
      daysTillCompStart = Math.ceil(diffInMilliseconds / (1000 * 60 * 60 * 24));
    }
    // Time since comp end
    if (endDate != null) {
      const diffInMilliseconds = new Date(endDate).getTime() - now.getTime();
      daysSinceCompEnd = Math.ceil(diffInMilliseconds / (1000 * 60 * 60 * 24));
    }

    comps.push({
      ...rest,
      ageInHours: hoursDiff,
      daysTillCompStart,
      daysSinceCompEnd,
      startDate,
      endDate,
    });

    if (comps.length >= MAX_UNIQUE_QUERIES) break;
  }

  return comps;
}
