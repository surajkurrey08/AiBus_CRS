import mongoose from "mongoose";
import { readConfig } from "../config/env.js";
import { migratePhase3Reliability } from "../modules/owner-panel/migrations/phase3-reliability.js";
await mongoose.connect(readConfig().MONGODB_URI, { autoIndex: false, autoCreate: false });
try {
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== "isdbgrid") throw new Error("Phase 3 requires MongoDB replica-set or mongos transaction support");
  const apply = process.argv.includes("--apply");
  const actorId = process.argv.find((a) => a.startsWith("--actor-id="))?.slice(11);
  console.log(JSON.stringify(await migratePhase3Reliability(apply, actorId), null, 2));
} finally { await mongoose.disconnect(); }
