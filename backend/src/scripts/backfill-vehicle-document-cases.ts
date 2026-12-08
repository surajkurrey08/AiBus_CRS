import mongoose from "mongoose";
import { readConfig } from "../config/env.js";
import "../models/index.js";
import { backfillLegacyVehicleDocumentCases } from "../modules/owner-panel/services/vehicle-doc-workflow.service.js";

const apply = process.argv.includes("--apply");

async function main() {
  const config = readConfig();
  await mongoose.connect(config.MONGODB_URI, { autoIndex: false });
  try {
    const summary = await backfillLegacyVehicleDocumentCases({ apply });
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("backfill-vehicle-document-cases.ts")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
