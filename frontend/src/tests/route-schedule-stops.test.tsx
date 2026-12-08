// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { RouteScheduleStops } from "../features/car-trip-master/RouteScheduleStops";
afterEach(cleanup);
it("detects origin, via and destination times across midnight and permits manual adjustments", () => {
  const onChange = vi.fn();
  const route = {
    source: "Mumbai",
    destination: "Pune",
    durationMinutes: 210,
    distanceKm: 150,
    viaStops: [{ city: "Lonavala", durationMinutes: 150 }],
    boarding: [
      { name: "Mumbai Stand" },
      { name: "Highway", locationId: "lon-point" },
    ],
    dropping: [{ name: "Pune Stand" }],
  };
  const props = {
    route,
    locations: [{ _id: "lon-point", cityId: "lon" }],
    cities: [{ _id: "lon", name: "Lonavala" }],
    departure: "2030-12-01T23:00",
    arrival: "2030-12-02T02:30",
    overrides: null,
    onChange,
  };
  const { rerender } = render(<RouteScheduleStops {...props} />);
  expect(
    (screen.getByLabelText("boarding time for Highway") as HTMLInputElement)
      .value,
  ).toBe("2030-12-02T01:30");
  expect(
    (screen.getByLabelText("dropping time for Pune Stand") as HTMLInputElement)
      .value,
  ).toBe("2030-12-02T02:30");
  fireEvent.change(screen.getByLabelText("boarding time for Highway"), {
    target: { value: "2030-12-02T01:40" },
  });
  expect(onChange).toHaveBeenCalledWith({
    boarding: [0, 160],
    dropping: [210],
  });
  rerender(
    <RouteScheduleStops
      {...props}
      departure="2030-12-01T22:00"
      arrival="2030-12-02T01:30"
    />,
  );
  expect(
    (screen.getByLabelText("boarding time for Highway") as HTMLInputElement)
      .value,
  ).toBe("2030-12-02T00:30");
});
