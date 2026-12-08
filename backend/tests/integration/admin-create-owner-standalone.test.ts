import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { readConfig } from "../../src/config/env.js";
import * as M from "../../src/models/index.js";
import { hashPassword } from "../../src/modules/auth/index.js";

let mongo: MongoMemoryServer;
const config = readConfig({
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1/admin_create_owner_standalone_test",
  JWT_SECRET: "s".repeat(64),
  WEB_ORIGIN: "http://127.0.0.1:5173",
  ADMIN_WEB_ORIGIN: "http://127.0.0.1:5174",
  OWNER_WEB_ORIGIN: "http://127.0.0.1:5177",
});
const app = createApp(config, { check: async () => true }, async () => true);

describe("Admin Create Owner — Standalone MongoDB & Strict Schema Safety", () => {
  let adminToken: string;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create({
      binary: { version: "7.0.14" },
    });
    await mongoose.connect(mongo.getUri("admin_create_owner_standalone_test"));
    await Promise.all(
      Object.values(mongoose.models).map((model) => model.init()),
    );

    const passwordHash = await hashPassword("StrongPass@2026");
    await M.User.create({
      name: "Platform Super Admin",
      email: "superadmin-standalone@crs.test",
      passwordHash,
      role: "super_admin",
      platformFinanceRead: true,
      active: true,
    });

    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .set("X-Aibus-Client", "admin")
      .send({
        email: "superadmin-standalone@crs.test",
        password: "StrongPass@2026",
      });
    expect(loginRes.status).toBe(200);
    adminToken = loginRes.body.data.accessToken;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  it("creates independent vehicle owner cleanly on standalone MongoDB and returns 409 on duplicate email", async () => {
    const createRes = await request(app)
      .post("/api/v1/platform/owners")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Origin", "http://127.0.0.1:5174")
      .send({
        name: "Kishor",
        email: "kishor@gmail.com",
        password: "Kishor@2001",
        phone: "8880989741",
        companyName: "worknai",
        city: "",
        state: "",
        verificationStatus: "Verified",
        status: "Active",
        reason: "Initial independent vehicle owner onboarding",
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data).toMatchObject({
      name: "Kishor",
      email: "kishor@gmail.com",
      status: "Active",
      verificationStatus: "Verified",
    });

    const profileCount = await M.OwnerProfile.countDocuments({ email: "kishor@gmail.com" });
    const userCount = await M.User.countDocuments({
      email: "kishor@gmail.com",
      role: "vehicle_owner",
    });
    expect(profileCount).toBe(1);
    expect(userCount).toBe(1);

    const dupRes = await request(app)
      .post("/api/v1/platform/owners")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Origin", "http://127.0.0.1:5174")
      .send({
        name: "Kishor Duplicate",
        email: "kishor@gmail.com",
        password: "Kishor@2001",
        phone: "8880989742",
        companyName: "worknai",
        city: "",
        state: "",
        verificationStatus: "Verified",
        status: "Active",
        reason: "Duplicate email test",
      });

    expect(dupRes.status).toBe(409);
  });

  it("reconciles stale non-partial User unique indexes so multiple independent owners can be created", async () => {
    await M.User.collection.dropIndex("ownerLoginId_1").catch(() => undefined);
    await M.User.collection.dropIndex("operatorId_1_fleetOwnerId_1").catch(() => undefined);
    await M.User.collection.createIndex(
      { ownerLoginId: 1 },
      { unique: true, sparse: true, name: "ownerLoginId_1" },
    );
    await M.User.collection.createIndex(
      { operatorId: 1, fleetOwnerId: 1 },
      { unique: true, sparse: true, name: "operatorId_1_fleetOwnerId_1" },
    );

    const secondRes = await request(app)
      .post("/api/v1/platform/owners")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Origin", "http://127.0.0.1:5174")
      .send({
        name: "Rohan",
        email: "rohan@gmail.com",
        password: "Rohan@2001",
        phone: "8989565678",
        companyName: "Sjain",
        city: "",
        state: "",
        verificationStatus: "Verified",
        status: "Active",
        reason: "Initial independent vehicle owner onboarding",
      });

    expect(secondRes.status).toBe(201);
    expect(secondRes.body.data).toMatchObject({
      name: "Rohan",
      email: "rohan@gmail.com",
    });
  });
});
