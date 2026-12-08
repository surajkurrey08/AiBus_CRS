export type ViaSegment = {
  city: string;
  distanceKm?: string;
  durationMinutes?: string;
};

// Both stored values and editor inputs are cumulative from the route origin.
export function segmentInputs(
  stops: { city: string; distanceKm?: number; durationMinutes?: number }[],
): ViaSegment[] {
  return stops.map((stop) => ({
    city: stop.city || "",
    distanceKm: stop.distanceKm == null ? undefined : String(stop.distanceKm),
    durationMinutes:
      stop.durationMinutes == null ? undefined : String(stop.durationMinutes),
  }));
}
const numberOrMissing = (value?: string) =>
  value == null || value.trim() === "" ? undefined : Number(value);
const round = (value: number) => Math.round(value * 100) / 100;
export function calculateSegments(
  stops: ViaSegment[],
  distance: string,
  duration: number,
) {
  let previousKm = 0,
    previousMinutes = 0;
  let invalidOrder = false,
    missingValues = false,
    exceedsTotals = false;
  const totalKm = numberOrMissing(distance);
  const rows = stops.map((stop) => {
    const km = numberOrMissing(stop.distanceKm),
      minutes = numberOrMissing(stop.durationMinutes);
    const legKm = km == null ? undefined : round(km - previousKm);
    const legMinutes = minutes == null ? undefined : minutes - previousMinutes;
    if (stop.city.trim()) {
      missingValues ||= km == null || minutes == null;
      invalidOrder ||=
        (km != null && (!Number.isFinite(km) || km < previousKm)) ||
        (minutes != null &&
          (!Number.isInteger(minutes) || minutes < previousMinutes));
      exceedsTotals ||=
        (km != null && totalKm != null && km > totalKm) ||
        (minutes != null && minutes > duration);
      if (km != null) previousKm = km;
      if (minutes != null) previousMinutes = minutes;
    }
    return {
      ...stop,
      km,
      minutes,
      legKm,
      legMinutes,
      cumulativeKm: km ?? 0,
      cumulativeMinutes: minutes ?? 0,
    };
  });
  return {
    rows,
    invalidOrder,
    missingValues,
    exceedsTotals,
    remainingKm: totalKm == null ? undefined : round(totalKm - previousKm),
    remainingMinutes: duration - previousMinutes,
  };
}
