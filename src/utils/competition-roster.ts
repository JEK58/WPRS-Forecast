import type { Pilot } from "@/types/common";
import { CIVL_PLACEHOLDER_ID } from "@/utils/constants";

export function isRosterPilotId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= 2_147_483_647 &&
    value !== CIVL_PLACEHOLDER_ID
  );
}

export function getRosterIds(pilots: Pilot[]) {
  const active = pilots.filter(
    ({ status }) => !/\b(cancelled|canceled|withdrawn)\b/i.test(status ?? ""),
  );
  const registered = new Set<number>();
  const confirmed = new Set<number>();
  for (const pilot of active) {
    if (!isRosterPilotId(pilot.civlID)) continue;
    registered.add(pilot.civlID);
    if (pilot.confirmed && !pilot.noShow) confirmed.add(pilot.civlID);
  }
  return { registered: [...registered], confirmed: [...confirmed] };
}
