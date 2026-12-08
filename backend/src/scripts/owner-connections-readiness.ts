import mongoose from "mongoose";
import { readConfig } from "../config/env.js";
import { migrateOwnerConnections } from "../modules/owner-panel/migrations/owner-connections.js";

await mongoose.connect(readConfig().MONGODB_URI, {
  autoIndex: false,
  autoCreate: false,
});
try {
  const apply = process.argv.includes("--apply");
  const actorId = process.argv
    .find((arg) => arg.startsWith("--actor-id="))
    ?.slice(11);
  if (apply) {
    const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
    if (!hello.setName && hello.msg !== "isdbgrid")
      throw Error("Owner connections require MongoDB replica-set transactions");
  }
  console.log(
    JSON.stringify(await migrateOwnerConnections(apply, actorId), null, 2),
  );
} finally {
  await mongoose.disconnect();
}
