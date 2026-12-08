import { recordRealtime } from "../services/observability.service.js";
import { createAdapter } from "@socket.io/redis-adapter";
import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { allowedWebOrigins, type Config } from "../config/env.js";
import { User } from "../models/index.js";
import { principal } from "../modules/auth/index.js";
export function attachRealtime(
  server: HttpServer,
  config: Config,
  adapter?: ReturnType<typeof createAdapter>,
) {
  const io = new Server(server, {
    cors: { origin: allowedWebOrigins(config), credentials: true },
    maxHttpBufferSize: 16 * 1024,
    transports: ["websocket"],
  });
  if (adapter) io.adapter(adapter);
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== "string") throw new Error("Missing token");
      const auth = await principal(token, config);
      if (auth.role === "vehicle_owner") {
        const user: any = await User.findOne({ _id: auth.userId, active: true, role: "vehicle_owner" })
          .select("fleetOwnerId ownerProfileId")
          .lean();
        if (user?.ownerProfileId) {
          socket.data.room = `owner:${user.ownerProfileId}`;
        } else if (auth.operatorId && user?.fleetOwnerId) {
          socket.data.room = `owner:${auth.operatorId}:${user.fleetOwnerId}`;
        } else {
          throw new Error("Vehicle owner context required");
        }
      } else if (auth.permissions.includes("platform:bookings:read")) {
        socket.data.room = "platform:bookings";
      } else if (auth.operatorId && auth.agentId) {
        socket.data.room = `agent:${auth.operatorId}:${auth.agentId}`;
      } else {
        if (!auth.operatorId || auth.agentId || auth.role === "partner")
          throw new Error("Operator staff context required");
        socket.data.room = `operator:${auth.operatorId}`;
      }
      socket.data.auth = auth;
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });
  recordRealtime(0, !!adapter);
  io.on("connection", (socket) => {
    recordRealtime(io.engine.clientsCount, !!adapter);
    void socket.join(socket.data.room);
    const timer = setInterval(async () => {
      try {
        await principal(String(socket.handshake.auth.token), config);
      } catch {
        socket.disconnect(true);
      }
    }, 15000);
    timer.unref();
    socket.on("disconnect", () => { clearInterval(timer); recordRealtime(io.engine.clientsCount, !!adapter); }); /* No client-controlled room joins or mutation events. */
  });
  return io;
}
