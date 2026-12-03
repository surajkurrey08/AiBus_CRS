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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { VehicleLayoutEditor } from "../features/car-layout/VehicleLayoutEditor";
import {
  VEHICLE_LAYOUT_PRESETS,
  type VehicleLayoutPreset,
} from "../features/car-layout/vehicleLayoutPresets";

const ws = vi.hoisted(() => ({
  demo: false,
  revision: 0,
  user: { permissions: ["read", "fleet:write"] },
  records: { buses: [] },
  raw: { cars: [] },
  refresh: vi.fn(async () => {}),
  notify: vi.fn(),
}));

vi.mock("../context/WorkspaceContext", () => ({ useWorkspace: () => ws }));
vi.mock("../api/client", () => ({ api: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  ws.demo = false;
  ws.user.permissions = ["read", "fleet:write"];
});

afterEach(cleanup);

describe("VEHICLE_LAYOUT_PRESETS", () => {
  const expectedSpecs: [string, "Car" | "Mini Bus", number, boolean][] = [
    ["Sedan (4+1)", "Car", 4, true],
    ["SUV / MUV (6+1)", "Car", 6, true],
    ["Ertiga / Innova (7+1)", "Car", 7, true],
    ["Tempo Traveller (9+1)", "Mini Bus", 9, true],
    ["Tempo Traveller (12+1)", "Mini Bus", 12, true],
    ["Tempo Traveller (14+1)", "Mini Bus", 14, true],
    ["Mini Bus (17+1)", "Mini Bus", 17, false],
    ["Mini Bus (20+1)", "Mini Bus", 20, false],
  ];

  it("defines all 8 presets matching passenger counts, unique positions, and driver lock rules", () => {
    expect(VEHICLE_LAYOUT_PRESETS).toHaveLength(8);
    expectedSpecs.forEach(([label, vehicleType, capacity, passengerBesideDriver], index) => {
      const preset: VehicleLayoutPreset = VEHICLE_LAYOUT_PRESETS[index];
      expect(preset.label).toBe(label);
      expect(preset.vehicleType).toBe(vehicleType);
      expect(preset.passengerCapacity).toBe(capacity);

      const drivers = preset.seats.filter((s) => s.number === "D");
      const passengers = preset.seats.filter((s) => s.number !== "D");
      expect(drivers).toHaveLength(1);
      expect(passengers).toHaveLength(capacity);
      expect(drivers[0].row).toBe(0);

      // Unique seat numbers & unique (row, column) positions
      expect(new Set(preset.seats.map((s) => s.number)).size).toBe(
        preset.seats.length,
      );
      expect(new Set(preset.seats.map((s) => `${s.row}:${s.column}`)).size).toBe(
        preset.seats.length,
      );

      const frontPassenger = preset.seats.find(
        (s) => s.row === 0 && s.number !== "D",
      );
      if (passengerBesideDriver) {
        expect(frontPassenger?.number).toBe("CS-1");
        expect(frontPassenger?.column).toBe(0);
      } else {
        expect(frontPassenger).toBeUndefined();
      }
    });

    // Preserve middle gap between twin/rear seats where shown in the reference image
    const byId = Object.fromEntries(
      VEHICLE_LAYOUT_PRESETS.map((p) => [p.id, p]),
    );
    expect(
      byId["suv-muv-6"].seats.find((s) => s.row === 1 && s.column === 1),
    ).toBeUndefined();
    expect(
      byId["suv-muv-6"].seats.find((s) => s.number === "CS-6"),
    ).toMatchObject({ row: 3, column: 1 });
    expect(
      byId["ertiga-innova-7"].seats.find((s) => s.row === 3 && s.column === 1),
    ).toBeUndefined();
    expect(
      byId["tempo-traveller-9"].seats.some((s) => s.row > 0 && s.column === 1),
    ).toBe(false);
    expect(
      byId["mini-bus-20"].seats.some((s) => s.column === 1),
    ).toBe(false);
  });
});

describe("VehicleLayoutEditor presets and custom layout flow", () => {
  it("loads presets without auto-saving, renders car and mini-bus cabins, edits positions, and saves reusable templates", async () => {
    const existingTemplate = {
      _id: "layout-old-1",
      name: "Legacy Coach",
      vehicleType: "Bus",
      createdAt: "2026-12-01T06:00:00.000Z",
      seats: [
        { number: "D", row: 0, column: 3 },
        { number: "CS-1", row: 1, column: 0 },
      ],
    };

    const apiMock = vi.mocked(api).mockImplementation(async (path, options) => {
      if (path.startsWith("/operator/cars")) return { data: [] };
      if (path.startsWith("/operator/vehicle-layouts") && (!options?.method || options.method === "GET")) {
        return {
          data: [existingTemplate],
          meta: { page: 1, limit: 100, total: 1, pages: 1 },
        };
      }
      if (path === "/operator/vehicle-layouts" && options?.method === "POST") {
        const body = JSON.parse(String(options.body));
        return {
          data: {
            _id: "layout-new-7",
            createdAt: "2026-12-03T06:00:00.000Z",
            ...body,
          },
        };
      }
      return { data: [] };
    });

    const user = userEvent.setup();
    render(<VehicleLayoutEditor />);

    // Wait for initial templates to finish loading
    expect(await screen.findByText(/Saved seat layouts \(1\)/)).toBeTruthy();
    // Never inserts duplicate templates automatically on load
    expect(apiMock).not.toHaveBeenCalledWith(
      "/operator/vehicle-layouts",
      expect.objectContaining({ method: "POST" }),
    );

    // Presets immediately available; default Car shows Sedan (4+1) inside CarBlueprint
    const preview = screen.getByRole("group", { name: "Seat layout preview" });
    expect(preview.querySelector(".car-blueprint-svg")).toBeTruthy();
    expect(screen.getByText(/4 passenger seats \+ 1 locked driver seat/i)).toBeTruthy();

    // Select Ertiga / Innova (7+1) preset
    await user.selectOptions(screen.getByLabelText("Layout preset"), "ertiga-innova-7");
    expect((screen.getByLabelText("Passenger capacity") as HTMLInputElement).value).toBe("7");
    expect(screen.getByText(/7 passenger seats \+ 1 locked driver seat/i)).toBeTruthy();
    expect(within(preview).getByText("Driver")).toBeTruthy();
    expect(within(preview).getByText("7")).toBeTruthy();

    // Edit seat 7 column from 1 to 2 before saving
    const seat7RowLabel = screen.getByText("Seat 7").closest("div")!;
    const colInput = within(seat7RowLabel).getByLabelText("Column") as HTMLInputElement;
    fireEvent.change(colInput, { target: { value: "2" } });
    expect(colInput.value).toBe("2");

    // Enter template name & save via existing backend API
    await user.type(screen.getByLabelText("Template name"), "Innova Touring");
    await user.click(screen.getByRole("button", { name: "Save template" }));

    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith(
        "/operator/vehicle-layouts",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    const savedBody = JSON.parse(
      String(
        apiMock.mock.calls.find(
          ([path, opts]) => path === "/operator/vehicle-layouts" && opts?.method === "POST",
        )?.[1]?.body,
      ),
    );
    expect(savedBody.vehicleType).toBe("Car");
    expect(savedBody.seats).toHaveLength(8);
    expect(savedBody.seats.find((s: { number: string }) => s.number === "CS-7")).toMatchObject({
      row: 3,
      column: 1,
    });
    expect(screen.getByText("Innova Touring")).toBeTruthy();
    expect(screen.getByText("Legacy Coach")).toBeTruthy();

    // Switch to Mini Bus -> renders MiniBusCabin and all 5 Traveller / Mini Bus presets
    await user.selectOptions(screen.getByLabelText("Vehicle type"), "Mini Bus");
    expect(screen.getByRole("group", { name: "Mini bus seat layout" })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Tempo Traveller \(9\+1\)/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Tempo Traveller \(12\+1\)/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Tempo Traveller \(14\+1\)/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Mini Bus \(17\+1\)/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Mini Bus \(20\+1\)/ })).toBeTruthy();

    await user.selectOptions(screen.getByLabelText("Layout preset"), "mini-bus-20");
    expect((screen.getByLabelText("Passenger capacity") as HTMLInputElement).value).toBe("20");
    expect(screen.getByText(/20 passenger seats \+ 1 locked driver seat/i)).toBeTruthy();

    // Verify Custom layout mode supports custom capacity and seat count
    await user.selectOptions(screen.getByLabelText("Layout preset"), "custom");
    fireEvent.change(screen.getByLabelText("Passenger capacity"), {
      target: { value: "16" },
    });
    expect(screen.getByText(/16 passenger seats \+ 1 locked driver seat/i)).toBeTruthy();
  });
});
