import Box from "@/components/ui/Box";
import { fetchHistory } from "../lib/data";
import Link from "next/link";
import { unstable_noStore as noStore } from "next/cache";
import { PageContainer } from "@/components/layout/PageContainer";
import { fetchForecastAccuracy } from "@/app/lib/competition-insights-data";
import { SNAPSHOT_DAYS } from "@/app/lib/competition-insights";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/Table";

const errorFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

export default async function History() {
  noStore();
  const [data, accuracy] = await Promise.all([
    fetchHistory(),
    fetchForecastAccuracy(),
  ]);

  const list = data.map((item) => {
    return (
      <li className="mb-2" key={item.id}>
        <p>{item.compTitle}</p>
        <p className="text-gray-500 dark:text-inherit">
          Forecast: <span className="me-1 text-green-500">{item.wprs}</span>
          <br />
          Actual: <span className="me-1 text-green-500">{item.actualWprs}</span>
          {item.tasks && item.tasks < 3 && (
            <span className="me-1">(Less than three tasks)</span>
          )}
        </p>
      </li>
    );
  });

  return (
    <PageContainer>
      <Box>
        <h2 className="card-title dark:text-slate-200">History</h2>
        <p className="mt-4">
          Compare the forecasted points to the points actually awarded in the
          official{" "}
          <Link
            className="text-green-500 hover:underline"
            target="_blank"
            href="https://civlcomps.org/ranking/paragliding-xc/competitions"
          >
            world ranking
          </Link>
          .
        </p>
        <p>
          This page is generated automatically. Some comps may be missing if the
          name on the comp website does not match the name in the world ranking.
        </p>
      </Box>
      <Box>
        <h3 className="text-lg font-semibold tracking-tight">
          Forecast accuracy by lead time
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Median absolute error in winner points across the past {SNAPSHOT_DAYS}{" "}
          days. Each band uses the latest confirmed-field forecast in that
          window per competition, matched to imported CIVL results with at least
          three tasks. Lead time is measured to midnight UTC on the start date.
        </p>
        {accuracy.some(({ sampleSize }) => sampleSize > 0) ? (
          <Table className="mt-2">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Before start</TableHead>
                <TableHead scope="col" className="text-right">
                  Median error
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Comps
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accuracy.map(({ minDays, maxDays, median, sampleSize }) => (
                <TableRow key={maxDays}>
                  <TableCell>
                    {minDays}–{maxDays} days
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {median === null
                      ? "—"
                      : `${errorFormat.format(median)} pts`}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {sampleSize}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            No pre-event forecasts match imported results in this period yet.
          </p>
        )}
      </Box>
      {list.length > 0 && (
        <Box>
          <ul>{list}</ul>
        </Box>
      )}
    </PageContainer>
  );
}
