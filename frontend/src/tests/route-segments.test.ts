import { expect, it } from "vitest";
import {
  calculateSegments,
  segmentInputs,
} from "../features/area/components/route-segments";

it("keeps origin-based offsets unchanged and calculates intermediate legs", () => {
  const stored = [
    { city: "Lonavala", distanceKm: 70, durationMinutes: 70 },
    { city: "Panvel", distanceKm: 120, durationMinutes: 120 },
    { city: "Thane", distanceKm: 160, durationMinutes: 180 },
  ];
  const inputs = segmentInputs(stored);
  expect(inputs[1].distanceKm).toBe("120");
  const result = calculateSegments(inputs, "200", 240);
  expect(result.rows.map((row) => [row.legKm, row.legMinutes])).toEqual([
    [70, 70],
    [50, 50],
    [40, 60],
  ]);
  expect(result.remainingKm).toBe(40);
  expect(result.remainingMinutes).toBe(60);
});
it("recalculates legs and remainder after edits, total changes and removing a city", () => {
  const stops = [
    { city: "Lonavala", distanceKm: "70", durationMinutes: "70" },
    { city: "Panvel", distanceKm: "120", durationMinutes: "120" },
  ];
  const result = calculateSegments(stops, "250", 300);
  expect(result.rows[1].km).toBe(120);
  expect(result.rows[1].legKm).toBe(50);
  expect(result.remainingKm).toBe(130);
  expect(calculateSegments(stops.slice(1), "200", 240).rows[0].legKm).toBe(120);
  const edited = calculateSegments(
    [{ ...stops[0], distanceKm: "80" }, stops[1]],
    "200",
    240,
  );
  expect(edited.rows[1].legKm).toBe(40);
});
it("flags missing, decreasing and over-total values instead of inventing route distances or times", () => {
  expect(
    calculateSegments([{ city: "Lonavala" }], "200", 240).missingValues,
  ).toBe(true);
  const stops = [
    { city: "Lonavala", distanceKm: "70", durationMinutes: "70" },
    { city: "Panvel", distanceKm: "60", durationMinutes: "50" },
  ];
  expect(calculateSegments(stops, "200", 240).invalidOrder).toBe(true);
  expect(
    calculateSegments(
      segmentInputs([
        { city: "Panvel", distanceKm: 220, durationMinutes: 260 },
      ]),
      "200",
      240,
    ).exceedsTotals,
  ).toBe(true);
});
