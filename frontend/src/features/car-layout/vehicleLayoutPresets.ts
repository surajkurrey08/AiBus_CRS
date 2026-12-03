export type VehicleLayoutType = "Car" | "Mini Bus" | "Bus";

export interface LayoutSeatPosition {
  number: string;
  row: number;
  column: number;
}

export interface VehicleLayoutPreset {
  id: string;
  label: string;
  vehicleType: "Car" | "Mini Bus";
  passengerCapacity: number;
  columns: number;
  summary: string;
  seats: LayoutSeatPosition[];
}

function twinRowSeats(pairRows: number, includeFinalRightSeat: boolean): LayoutSeatPosition[] {
  const seats: LayoutSeatPosition[] = [
    { number: "D", row: 0, column: 2 },
    { number: "CS-1", row: 0, column: 0 },
  ];
  for (let r = 1; r <= pairRows; r += 1) {
    seats.push({ number: `CS-${r * 2}`, row: r, column: 2 });
    seats.push({ number: `CS-${r * 2 + 1}`, row: r, column: 0 });
  }
  if (includeFinalRightSeat) {
    const lastNumber = pairRows * 2 + 2;
    seats.push({ number: `CS-${lastNumber}`, row: pairRows + 1, column: 2 });
  }
  return seats;
}

function twoPlusOneMiniBusSeats(rowsBehindFrontPair: number): LayoutSeatPosition[] {
  const seats: LayoutSeatPosition[] = [
    { number: "D", row: 0, column: 3 },
    { number: "CS-1", row: 1, column: 2 },
    { number: "CS-2", row: 1, column: 3 },
  ];
  for (let offset = 1; offset <= rowsBehindFrontPair; offset += 1) {
    const row = 1 + offset;
    const base = offset * 3;
    seats.push({ number: `CS-${base}`, row, column: 0 });
    seats.push({ number: `CS-${base + 1}`, row, column: 2 });
    seats.push({ number: `CS-${base + 2}`, row, column: 3 });
  }
  return seats;
}

export const VEHICLE_LAYOUT_PRESETS: readonly VehicleLayoutPreset[] = [
  {
    id: "sedan-4",
    label: "Sedan (4+1)",
    vehicleType: "Car",
    passengerCapacity: 4,
    columns: 3,
    summary: "4 passengers + 1 locked driver",
    seats: [
      { number: "D", row: 0, column: 2 },
      { number: "CS-1", row: 0, column: 0 },
      { number: "CS-4", row: 1, column: 0 },
      { number: "CS-3", row: 1, column: 1 },
      { number: "CS-2", row: 1, column: 2 },
    ],
  },
  {
    id: "suv-muv-6",
    label: "SUV / MUV (6+1)",
    vehicleType: "Car",
    passengerCapacity: 6,
    columns: 3,
    summary: "6 passengers + 1 locked driver",
    seats: [
      { number: "D", row: 0, column: 2 },
      { number: "CS-1", row: 0, column: 0 },
      { number: "CS-3", row: 1, column: 0 },
      { number: "CS-2", row: 1, column: 2 },
      { number: "CS-5", row: 2, column: 0 },
      { number: "CS-4", row: 2, column: 2 },
      { number: "CS-6", row: 3, column: 1 },
    ],
  },
  {
    id: "ertiga-innova-7",
    label: "Ertiga / Innova (7+1)",
    vehicleType: "Car",
    passengerCapacity: 7,
    columns: 3,
    summary: "7 passengers + 1 locked driver",
    seats: [
      { number: "D", row: 0, column: 2 },
      { number: "CS-1", row: 0, column: 0 },
      { number: "CS-3", row: 1, column: 0 },
      { number: "CS-2", row: 1, column: 2 },
      { number: "CS-5", row: 2, column: 0 },
      { number: "CS-4", row: 2, column: 2 },
      { number: "CS-7", row: 3, column: 0 },
      { number: "CS-6", row: 3, column: 2 },
    ],
  },
  {
    id: "tempo-traveller-9",
    label: "Tempo Traveller (9+1)",
    vehicleType: "Mini Bus",
    passengerCapacity: 9,
    columns: 3,
    summary: "9 passengers + 1 locked driver",
    seats: twinRowSeats(4, false),
  },
  {
    id: "tempo-traveller-12",
    label: "Tempo Traveller (12+1)",
    vehicleType: "Mini Bus",
    passengerCapacity: 12,
    columns: 3,
    summary: "12 passengers + 1 locked driver",
    seats: twinRowSeats(5, true),
  },
  {
    id: "tempo-traveller-14",
    label: "Tempo Traveller (14+1)",
    vehicleType: "Mini Bus",
    passengerCapacity: 14,
    columns: 3,
    summary: "14 passengers + 1 locked driver",
    seats: twinRowSeats(6, true),
  },
  {
    id: "mini-bus-17",
    label: "Mini Bus (17+1)",
    vehicleType: "Mini Bus",
    passengerCapacity: 17,
    columns: 4,
    summary: "17 passengers + 1 locked driver (2+1 cabin)",
    seats: twoPlusOneMiniBusSeats(5),
  },
  {
    id: "mini-bus-20",
    label: "Mini Bus (20+1)",
    vehicleType: "Mini Bus",
    passengerCapacity: 20,
    columns: 4,
    summary: "20 passengers + 1 locked driver (2+1 cabin)",
    seats: twoPlusOneMiniBusSeats(6),
  },
];

export function presetsForVehicleType(vehicleType: string): VehicleLayoutPreset[] {
  return VEHICLE_LAYOUT_PRESETS.filter(
    (preset) => preset.vehicleType === vehicleType,
  );
}

export function buildCustomVehicleSeats(
  capacity: number,
  vehicleType: string,
  columns: number,
): LayoutSeatPosition[] {
  const isCar = vehicleType === "Car";
  const rearColumns = isCar ? Math.max(1, Math.min(6, columns || 3)) : Math.max(1, Math.min(6, columns || 4));
  return [
    { number: "D", row: 0, column: rearColumns - 1 },
    ...Array.from({ length: capacity }, (_, index) => {
      const number = `CS-${index + 1}`;
      if (isCar && index === 0) return { number, row: 0, column: 0 };
      const rearIndex = isCar ? index - 1 : index;
      const row = 1 + Math.floor(rearIndex / rearColumns);
      const column =
        isCar && rearColumns === 3 && capacity === 6 && index === 5
          ? 2
          : rearIndex % rearColumns;
      return { number, row, column };
    }),
  ];
}
