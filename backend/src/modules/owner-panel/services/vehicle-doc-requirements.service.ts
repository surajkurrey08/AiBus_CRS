import * as M from "../../../models/index.js";

export interface RequirementSeed {
  code: string;
  documentType: (typeof M.vehicleDocumentTypes)[number];
  customTypeName?: string;
  mandatory: boolean;
  applicableCategories: string[];
  applicableStates: string[];
  applicablePermitTypes: string[];
  expiryRequired: boolean;
  requiresFrontAndBack: boolean;
  allowMultipleAttachments: boolean;
  verificationInstructions: string;
  displayOrder: number;
  active: boolean;
}

export const DEFAULT_DOCUMENT_REQUIREMENTS: RequirementSeed[] = [
  {
    code: "rc",
    documentType: "Registration Certificate (RC)",
    mandatory: true,
    applicableCategories: ["ALL"],
    applicableStates: ["ALL"],
    applicablePermitTypes: ["ALL"],
    expiryRequired: true,
    requiresFrontAndBack: true,
    allowMultipleAttachments: false,
    verificationInstructions:
      "Verify chassis/registration number, owner name, fitness/registration validity date, and readable front & back scan.",
    displayOrder: 10,
    active: true,
  },
  {
    code: "insurance",
    documentType: "Vehicle Insurance",
    mandatory: true,
    applicableCategories: ["ALL"],
    applicableStates: ["ALL"],
    applicablePermitTypes: ["ALL"],
    expiryRequired: true,
    requiresFrontAndBack: false,
    allowMultipleAttachments: true,
    verificationInstructions:
      "Verify active commercial passenger-carrying insurance policy number, insurer name, and expiry date.",
    displayOrder: 20,
    active: true,
  },
  {
    code: "puc",
    documentType: "Pollution Under Control Certificate (PUC)",
    mandatory: true,
    applicableCategories: [
      "4-Passenger Sedan",
      "7-Passenger MUV",
      "4-Passenger Hatchback",
      "6-Passenger SUV",
      "Custom Car",
      "Sedan",
      "Hatchback",
      "SUV",
      "MUV",
      "Luxury Car",
      "Tempo Traveller",
      "Mini Bus",
      "Bus",
      "Seater Bus",
      "Sleeper Bus",
      "AC Bus",
      "Non-AC Bus",
      "AC Sleeper",
      "Non-AC Sleeper",
      "AC Seater",
      "Non-AC Seater",
      "Semi Sleeper",
      "Mixed Seater/Sleeper",
    ],
    applicableStates: ["ALL"],
    applicablePermitTypes: ["ALL"],
    expiryRequired: true,
    requiresFrontAndBack: false,
    allowMultipleAttachments: false,
    verificationInstructions:
      "Confirm valid emission test certificate matching vehicle registration number.",
    displayOrder: 30,
    active: true,
  },
  {
    code: "fitness",
    documentType: "Fitness Certificate",
    mandatory: true,
    applicableCategories: ["ALL"],
    applicableStates: ["ALL"],
    applicablePermitTypes: ["ALL"],
    expiryRequired: true,
    requiresFrontAndBack: false,
    allowMultipleAttachments: false,
    verificationInstructions:
      "Confirm RTO Form 38 Fitness Certificate validity date for commercial passenger operations.",
    displayOrder: 40,
    active: true,
  },
  {
    code: "commercial_permit",
    documentType: "Commercial Vehicle Permit",
    mandatory: true,
    applicableCategories: ["ALL"],
    applicableStates: ["ALL"],
    applicablePermitTypes: ["ALL"],
    expiryRequired: true,
    requiresFrontAndBack: false,
    allowMultipleAttachments: true,
    verificationInstructions:
      "Verify valid commercial contract/stage carriage permit matching vehicle registration.",
    displayOrder: 50,
    active: true,
  },
  {
    code: "tourist_permit",
    documentType: "Tourist Permit",
    mandatory: false,
    applicableCategories: ["ALL"],
    applicableStates: ["ALL"],
    applicablePermitTypes: ["Tourist", "All India Tourist", "AITP"],
    expiryRequired: true,
    requiresFrontAndBack: false,
    allowMultipleAttachments: false,
    verificationInstructions:
      "Required for All India Tourist / state tourist operations; verify permit scope and expiry.",
    displayOrder: 60,
    active: true,
  },
  {
    code: "national_permit",
    documentType: "National Permit",
    mandatory: false,
    applicableCategories: [
      "Tempo Traveller",
      "Mini Bus",
      "Bus",
      "Seater Bus",
      "Sleeper Bus",
      "AC Bus",
      "Non-AC Bus",
      "AC Sleeper",
      "Non-AC Sleeper",
      "AC Seater",
      "Non-AC Seater",
      "Semi Sleeper",
      "Mixed Seater/Sleeper",
    ],
    applicableStates: ["ALL"],
    applicablePermitTypes: ["National", "Interstate"],
    expiryRequired: true,
    requiresFrontAndBack: false,
    allowMultipleAttachments: false,
    verificationInstructions:
      "Verify national/interstate permit authorization and authorization renewal date.",
    displayOrder: 70,
    active: true,
  },
  {
    code: "state_permit",
    documentType: "State Permit",
    mandatory: false,
    applicableCategories: ["ALL"],
    applicableStates: ["ALL"],
    applicablePermitTypes: ["State", "Intrastate"],
    expiryRequired: true,
    requiresFrontAndBack: false,
    allowMultipleAttachments: false,
    verificationInstructions:
      "Verify state permit validity and authorized route/region coverage.",
    displayOrder: 80,
    active: true,
  },
  {
    code: "road_tax",
    documentType: "Road Tax Receipt",
    mandatory: true,
    applicableCategories: ["ALL"],
    applicableStates: ["ALL"],
    applicablePermitTypes: ["ALL"],
    expiryRequired: true,
    requiresFrontAndBack: false,
    allowMultipleAttachments: false,
    verificationInstructions:
      "Verify current paid RTO quarterly/annual/lifetime motor vehicle tax receipt.",
    displayOrder: 90,
    active: true,
  },
  {
    code: "owner_identity",
    documentType: "Owner Identity or Ownership Proof",
    mandatory: false,
    applicableCategories: ["ALL"],
    applicableStates: ["ALL"],
    applicablePermitTypes: ["ALL"],
    expiryRequired: false,
    requiresFrontAndBack: true,
    allowMultipleAttachments: false,
    verificationInstructions:
      "Optional unless required by state/operator; verify registered owner name matches RC / PAN / Aadhaar.",
    displayOrder: 100,
    active: true,
  },
];

let seededOnce = false;

export async function ensureDefaultDocumentRequirements(session?: any) {
  if (!seededOnce) {
    const existingCount = await M.VehicleDocumentRequirement.countDocuments({}).session(session || null);
    if (existingCount === 0) {
      for (const reqItem of DEFAULT_DOCUMENT_REQUIREMENTS) {
        await M.VehicleDocumentRequirement.updateOne(
          { code: reqItem.code },
          { $setOnInsert: reqItem },
          { upsert: true, session: session || undefined },
        );
      }
    }
    seededOnce = true;
  }
}

export function resetRequirementSeedCache() {
  seededOnce = false;
}

function listMatches(allowed: string[] | undefined, value: string | undefined | null) {
  if (!allowed || allowed.length === 0 || allowed.includes("ALL")) return true;
  if (!value) return false;
  const normVal = value.trim().toLowerCase();
  return allowed.some((entry) => entry.trim().toLowerCase() === normVal || entry.trim().toLowerCase() === "all");
}

export function requirementAppliesToVehicle(
  rule: any,
  vehicle: {
    vehicleCategory?: string;
    category?: string;
    type?: string;
    fuelType?: string;
    operatingState?: string;
    permitType?: string;
  },
): boolean {
  if (!rule.active) return false;
  const category = vehicle.vehicleCategory || vehicle.category || vehicle.type || "Other";
  // Electric vehicles do not require PUC
  if (
    rule.code === "puc" &&
    (vehicle.fuelType === "Electric" || category === "Electric Vehicle")
  ) {
    return false;
  }
  const state = vehicle.operatingState || "ALL";
  const permit = vehicle.permitType || "Commercial";

  if (!listMatches(rule.applicableCategories, category)) return false;
  if (!listMatches(rule.applicableStates, state)) return false;

  // Permit rules with specific permit types match ALL if they are optional (they show up only if matching permit)
  if (!rule.mandatory && !rule.applicablePermitTypes?.includes("ALL")) {
    return listMatches(rule.applicablePermitTypes, permit);
  }
  if (!listMatches(rule.applicablePermitTypes, permit)) return false;
  return true;
}

export async function listApplicableRequirementsForVehicle(
  vehicle: {
    vehicleCategory?: string;
    category?: string;
    type?: string;
    fuelType?: string;
    operatingState?: string;
    permitType?: string;
  },
  session?: any,
) {
  await ensureDefaultDocumentRequirements(session);
  const rules = await M.VehicleDocumentRequirement.find({ active: true })
    .sort({ displayOrder: 1, code: 1 })
    .session(session || null)
    .lean();
  return (rules as any[]).filter((r) => requirementAppliesToVehicle(r, vehicle));
}

export async function listAllRequirementRules() {
  await ensureDefaultDocumentRequirements();
  const rows = await M.VehicleDocumentRequirement.find({})
    .sort({ displayOrder: 1, code: 1 })
    .lean();
  return (rows as any[]).map((r) => ({ ...r, id: String(r._id) }));
}
