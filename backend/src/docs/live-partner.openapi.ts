const query = (name: string, description: string, schema: object, required = false) => ({
  name,
  in: "query",
  description,
  required,
  schema,
});

export const livePartnerApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "AiBus Production Inventory API",
    version: "1.0.0",
    description:
      "Click Authorize and paste the production credential without the Bearer prefix. Then open Search live trips and click Try it out. Results come from the CRS for operators assigned to your partner account. If your credential has an IP allowlist, the browser's outbound IP must be allowed.",
  },
  servers: [{ url: "/api/v1/live" }],
  components: {
    securitySchemes: {
      ProductionCredential: { type: "http", scheme: "bearer" },
    },
  },
  paths: {
    "/trips/search": {
      get: {
        summary: "Search live trips",
        security: [{ ProductionCredential: [] }],
        parameters: [
          query("source", "Exact source city name in CRS", { type: "string" }, true),
          query("destination", "Exact destination city name in CRS", { type: "string" }, true),
          query("journeyDate", "Journey date in YYYY-MM-DD", { type: "string", format: "date" }, true),
          query("vehicleType", "Filter by vehicle type", { type: "string", enum: ["all", "bus", "car"], default: "all" }),
          query("page", "Page number", { type: "integer", minimum: 1, maximum: 10000, default: 1 }),
          query("limit", "Results per page", { type: "integer", minimum: 1, maximum: 100, default: 25 }),
        ],
        responses: {
          "200": { description: "Current trips and seat availability. Check meta.emptyReason when data is empty." },
          "400": { description: "Invalid search parameters." },
          "401": { description: "Production credential missing, invalid, or unavailable." },
          "403": { description: "Source IP is not allowed." },
          "409": { description: "No allowed operators are currently open for sales." },
          "413": { description: "Too many matching trips for this search." },
          "429": { description: "Request limit exceeded." },
        },
      },
    },
  },
};
