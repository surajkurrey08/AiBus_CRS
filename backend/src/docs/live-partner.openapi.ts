const query = (name: string, description: string, schema: object, required = false) => ({
  name,
  in: "query",
  description,
  required,
  schema,
});

const tripLookup = (summary: string) => ({
  get: {
    summary,
    security: [{ ProductionCredential: [] }],
    parameters: [{
      name: "id",
      in: "path",
      required: true,
      description: "Use the id returned by Search live trips.",
      schema: { type: "string", pattern: "^[a-fA-F0-9]{24}$" },
    }],
    responses: {
      "200": { description: "Current inventory for the authorized trip." },
      "400": { description: "Invalid trip ID." },
      "401": { description: "Production credential missing or unavailable." },
      "403": { description: "Source IP is not allowed." },
      "404": { description: "Trip is unavailable or outside the allowed operator list." },
      "409": { description: "No allowed operator is currently open for sales." },
      "429": { description: "Request limit exceeded." },
    },
  },
});

const string = { type: "string" };
const seats = { type: "array", items: string, minItems: 1, maxItems: 6 };
const fields = (properties: Record<string, object>, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const write = (summary: string, schema: object, pathId: boolean, status: number) => ({
  post: {
    ...tripLookup(summary).get,
    parameters: pathId ? tripLookup(summary).get.parameters : [],
    description: "This operation changes production CRS records and requires the matching Admin permission.",
    requestBody: { required: true, content: { "application/json": { schema } } },
    responses: {
      [status]: { description: "Operation accepted." },
      "400": { description: "Request validation failed." },
      "401": { description: "Production credential is required." },
      "403": { description: "IP or write permission is denied." },
      "404": { description: "Trip or booking is unavailable to this partner." },
      "409": { description: "Inventory, quote, booking state or credit conflict. Check error.code." },
      "429": { description: "Request limit exceeded." },
    },
  },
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
    "/trips/{id}/holds": write("Hold seats", fields({ seats }), true, 201),
    "/trips/{id}/quotes": write("Quote held seats", fields({ seats, holdId: string }), true, 200),
    "/bookings": write("Confirm a postpaid booking", fields({
      tripId: string,
      holdId: string,
      quoteId: string,
      checkoutReference: string,
      passengers: { type: "array", minItems: 1, maxItems: 6, items: fields({
        name: string, seat: string, boarding: string, dropping: string, phone: string,
        email: string, age: { type: "integer" },
        gender: { type: "string", enum: ["female", "male", "other", "unspecified"] },
      }, ["name", "seat"]) },
      contact: fields({ phone: string, email: string }, []),
    }, ["tripId", "holdId", "quoteId", "checkoutReference", "passengers"]), false, 201),
    "/bookings/{id}": {
      get: {
        ...tripLookup("Get own booking and cancellation status").get,
        parameters: [{ ...tripLookup("").get.parameters[0], description: "Booking ID returned by confirmation." }],
      },
    },
    "/bookings/{id}/cancellations": write("Request cancellation of own booking", fields({ reason: string }), true, 202),
    "/trips/{id}": tripLookup("Get live trip details"),
    "/trips/{id}/seats": tripLookup("Get live seat availability and fares"),
    "/trips/{id}/stops": tripLookup("Get boarding and dropping points"),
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
