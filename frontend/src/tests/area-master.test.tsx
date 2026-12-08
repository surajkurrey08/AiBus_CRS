// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { AreaMaster } from "../features/area/AreaMaster";
import { RouteStopAssignment } from "../features/area/components/RouteStopAssignment";
import { LocationBatchForm } from "../features/area/components/LocationBatchForm";
import { RouteForm } from "../features/area/components/RouteForm";
vi.mock("../api/client", () => ({ api: vi.fn() }));
const ws = vi.hoisted(() => ({
  demo: false,
  revision: 0,
  user: { permissions: ["read", "routes:write"] },
  raw: {},
  refresh: vi.fn(async () => {}),
  notify: vi.fn(),
}));
vi.mock("../context/WorkspaceContext", () => ({ useWorkspace: () => ws }));
beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  vi.mocked(api).mockImplementation(async (_path, options) =>
    options?.method
      ? { data: { _id: "city-1" } }
      : { data: [], meta: { page: 1, limit: 100, total: 0, pages: 1 } },
  );
});
afterEach(cleanup);
it("accepts origin-based KM and elapsed minutes and calculates each travel leg", async () => {
  const user = userEvent.setup();
  render(<RouteForm cities={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
  expect(screen.queryByLabelText("Departure time")).toBeNull();
  expect(screen.queryByLabelText("Arrival time")).toBeNull();
  await user.type(screen.getByLabelText("From / Origin city"), "Mumbai");
  await user.type(screen.getByLabelText("To / Destination city"), "Pune");
  fireEvent.change(screen.getByLabelText("Distance in km"), {
    target: { value: "200" },
  });
  fireEvent.change(screen.getByLabelText("Duration in minutes"), {
    target: { value: "240" },
  });
  await user.click(screen.getByRole("button", { name: "Add via city" }));
  await user.type(screen.getByLabelText("Via city 1"), "Thane");
  fireEvent.change(
    screen.getByLabelText("Via city 1 distance from origin in km"),
    {
      target: { value: "70" },
    },
  );
  fireEvent.change(
    screen.getByLabelText("Via city 1 elapsed minutes from origin"),
    {
      target: { value: "70" },
    },
  );
  await user.click(screen.getByRole("button", { name: "Add via city" }));
  await user.type(screen.getByLabelText("Via city 2"), "Lonavala");
  expect(
    (
      screen.getByLabelText(
        "Via city 2 distance from origin in km",
      ) as HTMLInputElement
    ).value,
  ).toBe("");
  expect(
    (
      screen.getByLabelText(
        "Via city 2 elapsed minutes from origin",
      ) as HTMLInputElement
    ).value,
  ).toBe("");
  // Manual overrides stay editable instead of appending to an auto value.
  await user.clear(
    screen.getByLabelText("Via city 2 distance from origin in km"),
  );
  await user.type(
    screen.getByLabelText("Via city 2 distance from origin in km"),
    "180",
  );
  fireEvent.change(
    screen.getByLabelText("Via city 2 elapsed minutes from origin"),
    {
      target: { value: "190" },
    },
  );
  expect(
    (screen.getByLabelText("Final destination city") as HTMLInputElement).value,
  ).toBe("Pune");
  expect(
    (
      screen.getByLabelText(
        "Final destination distance from origin in km",
      ) as HTMLInputElement
    ).value,
  ).toBe("200");
  expect(screen.getByLabelText("Calculated travel legs").textContent).toContain(
    "110 km",
  );
  expect(screen.getByLabelText("Calculated travel legs").textContent).toContain(
    "120 mins",
  );
  expect(
    (
      screen.getByLabelText(
        "Final destination elapsed minutes from origin",
      ) as HTMLInputElement
    ).value,
  ).toBe("240");
  fireEvent.change(screen.getByLabelText("Duration in minutes"), {
    target: { value: "120" },
  });
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(
    (
      screen.getByLabelText(
        "Final destination elapsed minutes from origin",
      ) as HTMLInputElement
    ).value,
  ).toBe("120");
  await user.click(screen.getByRole("button", { name: "Save route" }));
  expect(api).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Duration in minutes"), {
    target: { value: "240" },
  });
  await user.click(screen.getByRole("button", { name: "Save route" }));
  await waitFor(() => expect(api).toHaveBeenCalled());
  const payload = JSON.parse(vi.mocked(api).mock.calls[0][1]!.body as string);
  expect(payload).not.toHaveProperty("departure");
  expect(payload).not.toHaveProperty("arrival");
  expect(payload.viaStops).toEqual([
    { city: "Thane", distanceKm: 70, durationMinutes: 70 },
    { city: "Lonavala", distanceKm: 180, durationMinutes: 190 },
  ]);
});
it("creates a city from Area Master and refreshes the saved master data", async () => {
  const user = userEvent.setup();
  render(<AreaMaster />);
  const create = screen.getByRole("button", { name: "Create city" });
  await waitFor(() =>
    expect((create as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(create);
  const dialog = within(
    screen.getByRole("region", { name: /create|edit|add/i }),
  );
  await user.type(dialog.getByLabelText("City name"), "Pune");
  await user.type(dialog.getByLabelText("State / region"), "Maharashtra");
  await user.click(dialog.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(ws.refresh).toHaveBeenCalled());
  expect(api).toHaveBeenCalledWith("/operator/area-master/cities", {
    method: "POST",
    body: JSON.stringify({
      name: "Pune",
      state: "Maharashtra",
      country: "India",
      status: "Active",
    }),
  });
});
it("saves pickup order, city mapping and stop times for an existing route", async () => {
  const cities = [
    { _id: "pune", name: "Pune", state: "Maharashtra", status: "Active" },
    { _id: "mumbai", name: "Mumbai", state: "Maharashtra", status: "Active" },
  ];
  const locations = [
    {
      _id: "wakad",
      cityId: "pune",
      name: "Wakad",
      usage: "Pickup",
      status: "Active",
    },
    {
      _id: "hinjewadi",
      cityId: "pune",
      name: "Hinjewadi",
      usage: "Both",
      status: "Active",
    },
    {
      _id: "dadar",
      cityId: "mumbai",
      name: "Dadar",
      usage: "Drop",
      status: "Active",
    },
  ];
  const route = {
    _id: "route-1",
    source: "Pune",
    destination: "Mumbai",
    boarding: [{ name: "Wakad" }],
    dropping: [{ name: "Dadar" }],
    __v: 0,
  };
  vi.mocked(api).mockResolvedValue({ data: route });
  const saved = vi.fn(),
    user = userEvent.setup();
  render(
    <RouteStopAssignment
      routes={[route]}
      cities={cities}
      locations={locations}
      canWrite
      onSaved={saved}
    />,
  );
  await user.selectOptions(
    screen.getByLabelText("Route to configure"),
    "route-1",
  );
  await user.click(await screen.findByRole("checkbox", { name: "Hinjewadi" }));
  await user.click(
    screen.getByRole("button", { name: "Move Hinjewadi pickup earlier" }),
  );
  fireEvent.change(screen.getByLabelText("Pickup time for Hinjewadi"), {
    target: { value: "19:30" },
  });
  await user.click(screen.getByRole("button", { name: "Save route stops" }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  const call = vi
    .mocked(api)
    .mock.calls.find(([, options]) => options?.method === "PUT")!;
  expect(JSON.parse(call[1]!.body as string)).toEqual({
    sourceCityId: "pune",
    destinationCityId: "mumbai",
    boarding: [
      { locationId: "hinjewadi", time: "19:30" },
      { locationId: "wakad" },
    ],
    dropping: [{ locationId: "dadar" }],
    expectedVersion: 0,
  });
});

it("creates a route like Pune to Nashik from Route Master", async () => {
  const user = userEvent.setup();
  render(<AreaMaster defaultTab="routes" />);
  const create = screen.getByRole("button", { name: "Create route" });
  await waitFor(() =>
    expect((create as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(create);
  const dialog = within(
    screen.getByRole("region", { name: /create|edit|add/i }),
  );
  await user.clear(dialog.getByLabelText("From / Origin city"));
  await user.type(dialog.getByLabelText("From / Origin city"), "Pune");
  await user.clear(dialog.getByLabelText("To / Destination city"));
  await user.type(dialog.getByLabelText("To / Destination city"), "Nashik");
  await user.click(dialog.getByRole("button", { name: "Save route" }));
  await waitFor(() => expect(ws.refresh).toHaveBeenCalled());
  const postCall = vi
    .mocked(api)
    .mock.calls.find(
      ([path, options]) =>
        path === "/operator/routes" && options?.method === "POST",
    );
  expect(postCall).toBeDefined();
  const body = JSON.parse(postCall![1]!.body as string);
  expect(body.source).toBe("Pune");
  expect(body.destination).toBe("Nashik");
});

it("creates a route with highway note and comma-separated intermediate via cities", async () => {
  const user = userEvent.setup();
  render(<AreaMaster defaultTab="routes" />);
  const create = screen.getByRole("button", { name: "Create route" });
  await waitFor(() =>
    expect((create as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(create);
  const dialog = within(
    screen.getByRole("region", { name: /create|edit|add/i }),
  );
  await user.type(dialog.getByLabelText("From / Origin city"), "Pune");
  await user.type(dialog.getByLabelText("To / Destination city"), "Nashik");
  await user.type(dialog.getByLabelText("Distance in km"), "210");
  await user.type(
    dialog.getByLabelText("Highway / Via Route Note"),
    "Via NH-60",
  );
  await user.type(
    dialog.getByLabelText("Quick add via cities"),
    "Moshi, Chakan, Rajgurunagar",
  );
  await user.click(dialog.getByRole("button", { name: "Add stops" }));
  [50, 100, 150].forEach((km, index) => {
    fireEvent.change(
      dialog.getByLabelText(`Via city ${index + 1} distance from origin in km`),
      { target: { value: String(km) } },
    );
    fireEvent.change(
      dialog.getByLabelText(
        `Via city ${index + 1} elapsed minutes from origin`,
      ),
      { target: { value: String(km) } },
    );
  });
  await user.click(dialog.getByRole("button", { name: "Save route" }));
  await waitFor(() => expect(ws.refresh).toHaveBeenCalled());
  const postCall = vi
    .mocked(api)
    .mock.calls.find(
      ([path, options]) =>
        path === "/operator/routes" && options?.method === "POST",
    );
  const body = JSON.parse(postCall![1]!.body as string);
  expect(body.viaLabel).toBe("Via NH-60");
  expect(body.viaStops.map((s: any) => s.city)).toEqual([
    "Moshi",
    "Chakan",
    "Rajgurunagar",
  ]);
  expect(body.viaStops[0].distanceKm).toBeGreaterThan(0);
});

it("shows origin totals in the last destination row and remaining values separately", () => {
  render(
    <RouteForm
      cities={[]}
      onClose={vi.fn()}
      onSaved={vi.fn()}
      record={{
        source: "Mumbai",
        destination: "Pune",
        distanceKm: 150,
        durationMinutes: 120,
        viaStops: [{ city: "Panvel", distanceKm: 50, durationMinutes: 90 }],
      }}
    />,
  );
  const city = screen.getByLabelText(
    "Final destination city",
  ) as HTMLInputElement;
  const km = screen.getByLabelText(
    "Final destination distance from origin in km",
  ) as HTMLInputElement;
  const minutes = screen.getByLabelText(
    "Final destination elapsed minutes from origin",
  ) as HTMLInputElement;
  expect(city.value).toBe("Pune");
  expect(city.readOnly).toBe(true);
  expect(km.value).toBe("150");
  expect(minutes.value).toBe("120");
  expect(screen.getByLabelText("Remaining journey").textContent).toContain(
    "100 km",
  );
  expect(screen.getByLabelText("Remaining journey").textContent).toContain(
    "30 mins",
  );
  fireEvent.change(
    screen.getByLabelText("Via city 1 distance from origin in km"),
    { target: { value: "60" } },
  );
  fireEvent.change(
    screen.getByLabelText("Via city 1 elapsed minutes from origin"),
    { target: { value: "95" } },
  );
  expect(km.value).toBe("150");
  expect(minutes.value).toBe("120");
  expect(screen.getByLabelText("Remaining journey").textContent).toContain(
    "90 km",
  );
  expect(screen.getByLabelText("Remaining journey").textContent).toContain(
    "25 mins",
  );
  fireEvent.change(screen.getByLabelText("Distance in km"), {
    target: { value: "180" },
  });
  fireEvent.change(screen.getByLabelText("Duration in minutes"), {
    target: { value: "150" },
  });
  expect(km.value).toBe("180");
  expect(minutes.value).toBe("150");
  expect(screen.getByLabelText("Remaining journey").textContent).toContain(
    "120 km",
  );
  expect(screen.getByLabelText("Remaining journey").textContent).toContain(
    "55 mins",
  );
  fireEvent.change(screen.getByLabelText("To / Destination city"), {
    target: { value: "Lonavala" },
  });
  expect(city.value).toBe("Lonavala");
  fireEvent.click(screen.getByRole("button", { name: "Remove via city" }));
  expect(km.value).toBe("180");
  expect(minutes.value).toBe("150");
});

it("saves boarding and dropping locations without route-level times", async () => {
  const user = userEvent.setup();
  const { container } = render(
    <RouteForm
      cities={[]}
      onClose={vi.fn()}
      onSaved={vi.fn()}
      record={{
        _id: "route-timeless",
        source: "Mumbai",
        destination: "Pune",
        departure: "06:00",
        arrival: "09:00",
        durationMinutes: 180,
        boarding: [
          { name: "Mumbai Stand", time: "06:00", address: "Main road" },
        ],
        dropping: [{ name: "Pune Stand", time: "09:00" }],
      }}
    />,
  );
  expect(container.querySelector('input[type="time"]')).toBeNull();
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(api).toHaveBeenCalled());
  const body = JSON.parse(vi.mocked(api).mock.calls[0][1]!.body as string);
  expect(body.boarding).toEqual([
    { name: "Mumbai Stand", address: "Main road" },
  ]);
  expect(body.dropping).toEqual([{ name: "Pune Stand" }]);
  expect(body).not.toHaveProperty("departure");
  expect(body).not.toHaveProperty("arrival");
});

it("creates multiple points in one city and keeps only failed rows for retry", async () => {
  const saved = vi.fn();
  vi.mocked(api)
    .mockResolvedValueOnce({ data: { _id: "point1" } })
    .mockRejectedValueOnce(Error("Try again"))
    .mockResolvedValueOnce({ data: { _id: "point2" } });
  render(
    <LocationBatchForm
      cities={[{ _id: "lon", name: "Lonavala", state: "MH", status: "Active" }]}
      pois={[]}
      onClose={vi.fn()}
      onSaved={saved}
    />,
  );
  fireEvent.change(screen.getByLabelText("City"), { target: { value: "lon" } });
  fireEvent.change(screen.getByLabelText("Location name 1"), {
    target: { value: "Bus Stand" },
  });
  fireEvent.click(screen.getByRole("button", { name: "+ Add another point" }));
  fireEvent.change(screen.getByLabelText("Location name 2"), {
    target: { value: "Highway" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save all points" }));
  await screen.findByRole("alert");
  expect(
    (screen.getByLabelText("Location name 1") as HTMLInputElement).value,
  ).toBe("Highway");
  expect(screen.queryByLabelText("Location name 2")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save all points" }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(
    vi
      .mocked(api)
      .mock.calls.map(([, o]) => JSON.parse(o!.body as string).name),
  ).toEqual(["Bus Stand", "Highway", "Highway"]);
});
it("shows origin, via and destination points by city and persists selected IDs without duplicates", async () => {
  const cities = [
    { _id: "mum", name: "Mumbai", status: "Active" },
    { _id: "lon", name: "Lonavala", status: "Active" },
    { _id: "pun", name: "Pune", status: "Active" },
  ];
  const locations = [
    {
      _id: "p1",
      cityId: "lon",
      name: "Highway",
      usage: "Both",
      status: "Active",
    },
    {
      _id: "p2",
      cityId: "pun",
      name: "Pune Drop",
      usage: "Drop",
      status: "Active",
    },
    {
      _id: "p3",
      cityId: "other",
      name: "Wrong city",
      usage: "Both",
      status: "Active",
    },
  ];
  render(
    <RouteForm
      cities={cities}
      locations={locations}
      onClose={vi.fn()}
      onSaved={vi.fn()}
      record={{
        _id: "route1",
        source: "Mumbai",
        destination: "Pune",
        distanceKm: 150,
        durationMinutes: 210,
        viaStops: [{ city: "Lonavala", distanceKm: 100, durationMinutes: 150 }],
      }}
    />,
  );
  expect(screen.queryByText("Wrong city")).toBeNull();
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Lonavala - Highway - boarding" }),
  );
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Lonavala - Highway - dropping" }),
  );
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Pune - Pune Drop - dropping" }),
  );
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Lonavala - Highway - boarding" }),
  );
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Lonavala - Highway - boarding" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(api).toHaveBeenCalled());
  const body = JSON.parse(vi.mocked(api).mock.calls[0][1]!.body as string);
  expect(body.boarding.filter((p: any) => p.locationId === "p1")).toHaveLength(
    1,
  );
  expect(body.dropping.filter((p: any) => p.locationId)).toEqual([
    { name: "Highway", locationId: "p1" },
    { name: "Pune Drop", locationId: "p2" },
  ]);
  expect(body.boarding.every((p: any) => !p.time)).toBe(true);
});

it("adds a custom city in the pickup/drop form, selects it and preserves all entered point rows", async () => {
  const saved = vi.fn();
  vi.mocked(api).mockImplementation(async (path) =>
    path === "/operator/area-master/cities"
      ? {
          data: {
            _id: "new-lon",
            name: "Lonavala",
            state: "Maharashtra",
            country: "India",
            status: "Active",
          },
        }
      : { data: { _id: "point-new" } },
  );
  render(
    <LocationBatchForm
      cities={[]}
      pois={[]}
      onClose={vi.fn()}
      onSaved={saved}
    />,
  );
  fireEvent.change(screen.getByLabelText("Location name 1"), {
    target: { value: "Highway" },
  });
  fireEvent.click(screen.getByRole("button", { name: "+ Add another point" }));
  fireEvent.change(screen.getByLabelText("Location name 2"), {
    target: { value: "Bus Stand" },
  });
  fireEvent.click(screen.getByRole("button", { name: "+ Add custom city" }));
  fireEvent.change(screen.getByLabelText("Custom city name"), {
    target: { value: "Lonavala" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Save Lonavala to City Master" }),
  );
  await waitFor(() =>
    expect((screen.getByLabelText("City") as HTMLSelectElement).value).toBe(
      "new-lon",
    ),
  );
  expect(
    (screen.getByLabelText("Location name 1") as HTMLInputElement).value,
  ).toBe("Highway");
  expect(
    (screen.getByLabelText("Location name 2") as HTMLInputElement).value,
  ).toBe("Bus Stand");
  // Reuse the newly created city instead of creating a duplicate.
  fireEvent.click(screen.getByRole("button", { name: "+ Add custom city" }));
  fireEvent.change(screen.getByLabelText("Custom city name"), {
    target: { value: "lonavala" },
  });
  expect(
    screen.queryByRole("button", { name: "Save lonavala to City Master" }),
  ).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Use existing city" }));
  fireEvent.click(screen.getByRole("button", { name: "Save all points" }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  const calls = vi.mocked(api).mock.calls;
  expect(
    calls.filter(([path]) => path === "/operator/area-master/cities"),
  ).toHaveLength(1);
  expect(
    calls
      .filter(([path]) => path === "/operator/area-master/locations")
      .map(([, o]) => JSON.parse(o!.body as string)),
  ).toEqual([
    expect.objectContaining({ cityId: "new-lon", name: "Highway" }),
    expect.objectContaining({ cityId: "new-lon", name: "Bus Stand" }),
  ]);
});
