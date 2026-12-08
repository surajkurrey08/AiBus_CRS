const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const pathId = (name: string, description: string) => ({
  name,
  in: "path",
  required: true,
  description,
  schema: { type: "string", pattern: "^[a-fA-F0-9]{24}$", example: "665f1c9b2d6e4f0012ab3456" },
});
const query = (name: string, description: string, schema: object, required = false) => ({
  name,
  in: "query",
  description,
  required,
  schema,
});
const success = (description: string, schema: object) => ({
  description,
  content: { "application/json": { schema } },
});
const errorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: ref("ErrorResponse") } },
});
const commonErrors = {
  "400": errorResponse("Invalid parameter, ID, or request body. Read error.code and error.message."),
  "401": errorResponse("Credential missing, malformed, invalid, revoked, or production access unavailable."),
  "403": errorResponse("The source IP or the requested production permission is not allowed."),
  "404": errorResponse("The trip or booking does not exist or is outside this partner's authorized scope."),
  "409": errorResponse("The current trip, seat, hold, quote, credit, or booking state prevents this operation."),
  "413": errorResponse("Search scope exceeds the service limit. Narrow the route/date search."),
  "429": errorResponse("Rate limit exceeded. Wait before retrying."),
  "500": errorResponse("Unexpected server error. Share the requestId with support; never share the credential."),
};
const secured = { ProductionCredential: [] };
const jsonBody = (schema: object, description: string) => ({
  required: true,
  description,
  content: { "application/json": { schema } },
});

export const livePartnerApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "AiBus Live Production Partner API",
    version: "1.2.0",
    description: [
      "Production partner API for current CRS inventory and explicitly authorized postpaid booking/cancellation.",
      "Authenticate with the production credential issued in Admin → API Partners. In Swagger Authorize, paste the credential without the Bearer prefix. Keep it on a trusted server; do not expose it in a browser or source control.",
      "Data is limited to the partner's approved and currently enabled operator allowlist. Admin must separately grant postpaid booking/cancellation and a credit limit. All money values are integer INR paise (₹1 = 100 paise). Times are ISO-8601 timestamps; journeyDate is a CRS-local calendar date (Asia/Kolkata).",
      "Workflow: search → trip details/seats/stops → hold seats → quote held seats → partner checkout → confirm postpaid booking → retrieve booking; cancellation is a request reviewed by the operator. This API does not collect partner checkout payment.",
      "Every error has {error:{code,message,requestId}} and an X-Request-ID header. A successful empty search is HTTP 200 with meta.emptyReason.",
    ].join("\n\n"),
  },
  servers: [{ url: "/api/v1/live", description: "AiBus production API" }],
  tags: [
    { name: "01. Access & setup", description: "Check the production credential's currently granted capabilities." },
    { name: "02. Find trips", description: "Discover allowed CRS route cities and search currently sellable trips." },
    { name: "03. Inspect trip", description: "Check current details, seats, stops, fare and operator cancellation policy." },
    { name: "04. Reserve & book", description: "Hold seats, get a fare quote, complete partner checkout, then confirm against postpaid credit." },
    { name: "05. Booking & ticket", description: "Read the partner's own booking and issued ticket." },
    { name: "06. Cancellation & refunds", description: "Request cancellation and inspect the cancellation quote/refund state." },
    { name: "07. Other capabilities", description: "Explicitly unavailable live operations return a structured 501 response." },
  ],
  components: {
    securitySchemes: {
      ProductionCredential: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "aicar_live_<64 hexadecimal characters>",
        description: "Paste the complete production credential without the word Bearer. Sandbox credentials are not accepted.",
      },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["code", "message", "requestId"],
        properties: {
          code: { type: "string", example: "PRODUCTION_BOOKING_DISABLED" },
          message: { type: "string", example: "Production booking permission is required." },
          requestId: { type: "string", format: "uuid", example: "41133981-0fb1-4efe-ac8c-44eb438907a2" },
        },
      },
      ErrorResponse: {
        type: "object",
        required: ["error"],
        properties: { error: ref("Error") },
        example: { error: { code: "TRIP_NOT_FOUND", message: "No sellable trip found for this partner.", requestId: "41133981-0fb1-4efe-ac8c-44eb438907a2" } },
      },
      Seat: {
        type: "object",
        required: ["seatId", "isDriver", "isBookable", "state"],
        properties: {
          seatId: { type: "string", description: "CRS seat number. Use this exact value for holds/passengers.", example: "L1" },
          row: { type: "integer", nullable: true },
          column: { type: "integer", nullable: true },
          deck: { type: "string", nullable: true },
          category: { type: "string", nullable: true },
          isDriver: { type: "boolean" },
          isBookable: { type: "boolean" },
          farePaise: { type: "integer", minimum: 0, description: "Seat fare in INR paise." },
          state: { type: "string", enum: ["available", "held", "booked", "blocked", "quota", "non_bookable"] },
        },
      },
      Stop: {
        type: "object",
        properties: {
          name: { type: "string", example: "Pune" },
          time: { type: "string", nullable: true, example: "08:00" },
          address: { type: "string", nullable: true },
          landmark: { type: "string", nullable: true },
        },
        additionalProperties: true,
      },
      Trip: {
        type: "object",
        required: ["id", "operator", "vehicleType", "journeyDate", "departureAt", "route", "availableSeatsCount", "seats", "currency", "environment"],
        properties: {
          id: { type: "string", pattern: "^[a-fA-F0-9]{24}$", description: "Trip ID. Pass as {id} to trip, seat, stop, hold and quote endpoints." },
          tripNumber: { type: "string", nullable: true },
          operator: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
          vehicleType: { type: "string", enum: ["bus", "car"] },
          vehicle: { type: "object", description: "CRS vehicle summary; fields vary by vehicle type. photos contains permanent public Cloudinary vehicle photo URLs; no private documents or storage credentials are exposed.", properties: { photos: { type: "array", items: { type: "string", format: "uri" } } }, additionalProperties: true },
          car: { type: "object", nullable: true, properties: { make: { type: "string", nullable: true }, modelName: { type: "string", nullable: true } } },
          bus: { type: "object", nullable: true, properties: { name: { type: "string" }, type: { type: "string" }, amenities: { type: "array", items: { type: "string" } } } },
          vehicleCategory: { type: "string", nullable: true },
          journeyDate: { type: "string", format: "date", example: "2026-12-10" },
          departureAt: { type: "string", format: "date-time" },
          arrivalAt: { type: "string", format: "date-time", nullable: true },
          route: { type: "object", required: ["source", "destination", "boarding", "dropping"], properties: {
            source: { type: "string" }, destination: { type: "string" },
            boarding: { type: "array", items: ref("Stop") }, dropping: { type: "array", items: ref("Stop") },
          } },
          bookableCapacity: { type: "integer", minimum: 0 },
          totalPhysicalSeats: { type: "integer", minimum: 0 },
          availableSeatsCount: { type: "integer", minimum: 0 },
          seats: { type: "array", items: ref("Seat") },
          currency: { type: "string", enum: ["INR"] },
          environment: { type: "string", enum: ["production"] },
        },
      },
      TripListResponse: {
        type: "object", required: ["data", "meta"], properties: {
          data: { type: "array", items: ref("Trip") },
          meta: { type: "object", required: ["page", "limit", "total"], properties: {
            page: { type: "integer" }, limit: { type: "integer" }, total: { type: "integer" },
            emptyReason: { type: "string", enum: ["NO_ACTIVE_ROUTE_MATCH", "NO_PUBLISHED_TRIPS_MATCH"] },
          } },
        },
      },
      CapabilitiesResponse: { type: "object", required: ["data"], properties: { data: { type: "object", required: ["version", "environment", "inventory", "booking", "cancellation", "funding", "paymentMode", "livePayments", "liveRefunds", "reschedule", "partnerWallet", "postpaidCredit"], properties: {
        version: { type: "string" }, environment: { type: "string", enum: ["production"] }, inventory: { type: "boolean" }, productionCredential: { type: "boolean" }, allowedOperatorCount: { type: "integer" }, activeAllowedOperatorCount: { type: "integer" }, holds: { type: "boolean" }, booking: { type: "boolean", description: "Admin booking permission; actual confirmation also requires remaining postpaid credit." }, cancellation: { type: "boolean" }, postpaidCredit: { type: "object", required: ["currency", "limitPaise", "outstandingPaise", "availablePaise"], properties: { currency: { type: "string", enum: ["INR"] }, limitPaise: { type: "integer", minimum: 0 }, outstandingPaise: { type: "integer", minimum: 0 }, availablePaise: { type: "integer", minimum: 0 } } },
        funding: { type: "string" }, paymentMode: { type: "string", enum: ["partner_checkout_external"] }, livePayments: { type: "boolean", enum: [false] }, liveRefunds: { type: "boolean", enum: [false] }, partnerCheckoutRefunds: { type: "string" }, reschedule: { type: "boolean", enum: [false] }, partnerWallet: { type: "boolean", enum: [false] }, webhooks: { type: "string" },
      } } } },
      CityListResponse: { type: "object", required: ["data", "meta"], properties: { data: { type: "array", items: { type: "object", required: ["name", "searchValue"], properties: { name: { type: "string" }, searchValue: { type: "string", description: "Pass exactly as source or destination to trip search." } } } }, meta: { type: "object", properties: { page: { type: "integer" }, limit: { type: "integer" }, total: { type: "integer" } } } } },
      CancellationPolicyResponse: { type: "object", required: ["data"], properties: { data: { type: "object", properties: { tripId: { type: "string" }, configured: { type: "boolean" }, version: { type: "integer", nullable: true }, rules: { type: "array", items: { type: "object", properties: { hoursBefore: { type: "number" }, refundPercent: { type: "number", minimum: 0, maximum: 100 } } } }, partialSupported: { type: "boolean", enum: [false] }, eligibility: { type: "string" } } } } },
      TicketResponse: { type: "object", required: ["data"], properties: { data: { type: "object", required: ["bookingId", "pnr", "status", "issuedAt", "passengers", "environment"], properties: { bookingId: { type: "string", pattern: "^[a-fA-F0-9]{24}$" }, pnr: { type: "string" }, status: { type: "string", enum: ["valid", "cancelled"] }, issuedAt: { type: "string", format: "date-time" }, passengers: { type: "array", items: { type: "object", required: ["name", "seat"], properties: { name: { type: "string" }, seat: { type: "string" }, boarding: { type: "string", nullable: true }, dropping: { type: "string", nullable: true } } } }, environment: { type: "string", enum: ["production"] } } } } },
      CancellationQuoteResponse: { type: "object", required: ["data"], properties: { data: { type: "object", required: ["id", "expiresAt", "refundPaise", "retainedPaise", "currency", "partialSupported"], properties: { id: { type: "string", pattern: "^[a-fA-F0-9]{24}$", description: "Cancellation quote ID. Retain for operator support/review." }, expiresAt: { type: "string", format: "date-time" }, refundPaise: { type: "integer", minimum: 0 }, retainedPaise: { type: "integer", minimum: 0 }, currency: { type: "string", enum: ["INR"] }, partialSupported: { type: "boolean", enum: [false] } } } } },
      RefundStatusResponse: { type: "object", required: ["data"], properties: { data: { type: "object", required: ["bookingId", "bookingStatus", "cancellationStatus", "refund", "liveRefunds", "partnerCheckoutRefunds"], properties: { bookingId: { type: "string" }, bookingStatus: { type: "string" }, cancellationStatus: { type: "string", nullable: true }, refund: { type: "object", nullable: true, properties: { status: { type: "string" }, amountPaise: { type: "integer", nullable: true }, confirmedAt: { type: "string", format: "date-time", nullable: true } } }, liveRefunds: { type: "boolean", enum: [false] }, partnerCheckoutRefunds: { type: "boolean" } } } } },
      TripResponse: { type: "object", required: ["data"], properties: { data: ref("Trip") } },
      DataResponse: { type: "object", required: ["data"], properties: { data: {} } },
      HoldRequest: { type: "object", required: ["seats"], additionalProperties: false, properties: { seats: { type: "array", minItems: 1, maxItems: 6, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 12 }, example: ["L1", "L2"] } } },
      HoldResponse: { type: "object", required: ["data"], properties: { data: { type: "object", required: ["id", "seats", "expiresAt"], properties: { id: { type: "string", description: "Opaque hold ID; pass as holdId to quote and booking." }, seats: { type: "array", items: { type: "string" } }, expiresAt: { type: "string", format: "date-time" } } } } },
      QuoteRequest: { type: "object", required: ["seats", "holdId"], additionalProperties: false, properties: { seats: { type: "array", minItems: 1, maxItems: 6, uniqueItems: true, items: { type: "string", maxLength: 12 } }, holdId: { type: "string", minLength: 1, maxLength: 128 } } },
      QuoteResponse: { type: "object", required: ["data"], properties: { data: { type: "object", required: ["id", "holdId", "expiresAt", "totalPaise", "currency"], properties: { id: { type: "string", pattern: "^[a-fA-F0-9]{24}$", description: "Quote ID; pass as quoteId to booking." }, holdId: { type: "string" }, expiresAt: { type: "string", format: "date-time" }, totalPaise: { type: "integer", minimum: 1, description: "Final quote total in INR paise." }, currency: { type: "string", enum: ["INR"] } } } } },
      Passenger: { type: "object", required: ["name", "seat"], additionalProperties: false, properties: {
        name: { type: "string", minLength: 1, maxLength: 100 }, seat: { type: "string", minLength: 1, maxLength: 12 },
        phone: { type: "string", description: "Valid passenger phone number when supplied." }, boarding: { type: "string", maxLength: 200 }, dropping: { type: "string", maxLength: 200 },
        email: { type: "string", format: "email", maxLength: 254 }, age: { type: "integer", minimum: 0, maximum: 120 }, gender: { type: "string", enum: ["female", "male", "other", "unspecified"] },
      } },
      BookingRequest: { type: "object", required: ["tripId", "holdId", "quoteId", "checkoutReference", "passengers"], additionalProperties: false, properties: {
        tripId: { type: "string", pattern: "^[a-fA-F0-9]{24}$", description: "Trip ID from search." }, holdId: { type: "string", minLength: 1, maxLength: 128 },
        quoteId: { type: "string", pattern: "^[a-fA-F0-9]{24}$" }, checkoutReference: { type: "string", minLength: 1, maxLength: 128, description: "Stable unique partner checkout reference. Reuse the same value and body when retrying an uncertain request." },
        passengers: { type: "array", minItems: 1, maxItems: 6, items: ref("Passenger") },
        contact: { type: "object", additionalProperties: false, properties: { phone: { type: "string" }, email: { type: "string", format: "email", maxLength: 254 } } },
      } },
      Booking: { type: "object", required: ["id", "status", "pnr", "totalPaise", "currency"], properties: {
        id: { type: "string", pattern: "^[a-fA-F0-9]{24}$", description: "Booking ID returned on confirmation; use for GET booking or cancellation." },
        status: { type: "string", description: "Current CRS booking status." }, pnr: { type: "string", nullable: true }, totalPaise: { type: "integer", minimum: 0 }, currency: { type: "string", enum: ["INR"] },
        cancellationStatus: { type: "string", nullable: true }, checkoutRefundPaise: { type: "integer", nullable: true, description: "Partner checkout refund amount after approved cancellation, if recorded." },
      } },
      BookingResponse: { type: "object", required: ["data"], properties: { data: ref("Booking") } },
      CancellationRequest: { type: "object", required: ["reason"], additionalProperties: false, properties: { reason: { type: "string", minLength: 5, maxLength: 200 } } },
      CancellationResponse: { type: "object", required: ["data"], properties: { data: { type: "object", required: ["id", "bookingId", "status"], properties: { id: { type: "string", pattern: "^[a-fA-F0-9]{24}$" }, bookingId: { type: "string", pattern: "^[a-fA-F0-9]{24}$" }, status: { type: "string", description: "Cancellation request status; operator review is still required." } } } } },
    },
  },
  paths: {
    "/capabilities": { get: {
      tags: ["01. Access & setup"], operationId: "getLivePartnerCapabilities", summary: "01. Check production access and capabilities", description: "Shows which operations this credential can use under the partner's current Admin grants. Production payment collection and direct refunds are not supported; checkout/refunds happen on the partner's side, with postpaid settlement recorded by Admin.", security: [secured],
      responses: { "200": success("Current capabilities for this credential.", ref("CapabilitiesResponse")), ...commonErrors },
    } },
    "/cities": { get: {
      tags: ["02. Find trips"], operationId: "listLivePartnerCities", summary: "02. List cities available in allowed operator routes", description: "Returns unique city names from active routes belonging to this partner's allowed operators. Use searchValue verbatim as source/destination. City IDs are not used by the live search API.", security: [secured], parameters: [query("page", "1-based page.", { type: "integer", minimum: 1, maximum: 10000, default: 1 }), query("limit", "Page size, maximum 100.", { type: "integer", minimum: 1, maximum: 100, default: 25 })],
      responses: { "200": success("Paged allowed route city names.", ref("CityListResponse")), ...commonErrors },
    } },
    "/trips/search": {
      get: {
        tags: ["02. Find trips"], operationId: "searchLiveTrips", summary: "03. Search live CRS trips",
        description: "Returns currently sellable inventory only for operators enabled on this partner. Source and destination must exactly match active CRS route names. Search results include current seat states; verify availability again by creating a hold.",
        security: [secured], parameters: [
          query("source", "Exact active route source name in CRS.", { type: "string", minLength: 1, maxLength: 100, example: "Pune" }, true),
          query("destination", "Exact active route destination name in CRS; must differ from source.", { type: "string", minLength: 1, maxLength: 100, example: "Satara" }, true),
          query("journeyDate", "Journey date in YYYY-MM-DD (Asia/Kolkata CRS calendar).", { type: "string", format: "date", example: "2026-12-10" }, true),
          query("vehicleType", "Vehicle filter.", { type: "string", enum: ["all", "bus", "car"], default: "all" }),
          query("page", "1-based page number.", { type: "integer", minimum: 1, maximum: 10000, default: 1 }),
          query("limit", "Page size, maximum 100.", { type: "integer", minimum: 1, maximum: 100, default: 25 }),
        ], responses: {
          "200": success("Live CRS trip list. Empty data is valid; inspect meta.emptyReason.", ref("TripListResponse")),
          ...commonErrors,
        },
      },
    },
    "/trips/{id}": { get: {
      tags: ["03. Inspect trip"], operationId: "getLiveTrip", summary: "04. Get live trip details", description: "Returns the current sellable trip identified by the 24-character trip ID returned in search.", security: [secured], parameters: [pathId("id", "Trip ID from Search live CRS trips.")],
      responses: { "200": success("Trip details.", ref("TripResponse")), ...commonErrors },
    } },
    "/trips/{id}/seats": { get: {
      tags: ["03. Inspect trip"], operationId: "getLiveTripSeats", summary: "05. Get current seat availability", description: "Returns current seats and fare values. Seat state may change immediately; use Hold seats to reserve availability.", security: [secured], parameters: [pathId("id", "Trip ID from search.")],
      responses: { "200": success("Seat map and current available count.", { type: "object", properties: { data: { type: "object", properties: { tripId: { type: "string" }, seats: { type: "array", items: ref("Seat") }, availableSeatsCount: { type: "integer" }, currency: { type: "string", enum: ["INR"] } } } } }), ...commonErrors },
    } },
    "/trips/{id}/stops": { get: {
      tags: ["03. Inspect trip"], operationId: "getLiveTripStops", summary: "06. Get boarding and dropping points", security: [secured], parameters: [pathId("id", "Trip ID from search.")],
      responses: { "200": success("Route stops and timezone.", { type: "object", properties: { data: { type: "object", properties: { tripId: { type: "string" }, source: { type: "string" }, destination: { type: "string" }, boarding: { type: "array", items: ref("Stop") }, dropping: { type: "array", items: ref("Stop") }, timeZone: { type: "string", example: "Asia/Kolkata" } } } } }), ...commonErrors },
    } },
    "/trips/{id}/cancellation-policy": { get: {
      tags: ["03. Inspect trip"], operationId: "getLiveCancellationPolicy", summary: "07. Read operator cancellation policy", description: "This is the configured operator rule summary, not a final refund promise. Booking eligibility and financial treatment are rechecked for each cancellation quote and operator review.", security: [secured], parameters: [pathId("id", "Trip ID from search.")],
      responses: { "200": success("Trip's current operator cancellation policy.", ref("CancellationPolicyResponse")), ...commonErrors },
    } },
    "/trips/{id}/holds": { post: {
      tags: ["04. Reserve & book"], operationId: "createLiveSeatHold", summary: "08. Hold seats", description: "Temporarily holds one to six exact bookable seat IDs for this partner. Hold expires at expiresAt. Requires Admin postpaid booking permission. Credit is checked at booking confirmation.", security: [secured], parameters: [pathId("id", "Trip ID from search.")], requestBody: jsonBody(ref("HoldRequest"), "Seat IDs copied from the trip seat map."),
      responses: { "201": success("Hold created. Save data.id, data.seats, and data.expiresAt.", ref("HoldResponse")), ...commonErrors },
    } },
    "/trips/{id}/quotes": { post: {
      tags: ["04. Reserve & book"], operationId: "quoteLiveHeldSeats", summary: "09. Get final fare quote", description: "Quote the seats in the active hold. Save data.id as quoteId and confirm booking before expiresAt.", security: [secured], parameters: [pathId("id", "Trip ID from search.")], requestBody: jsonBody(ref("QuoteRequest"), "Use the same seat IDs and hold ID returned by Hold seats."),
      responses: { "200": success("Final CRS fare quote in INR paise.", ref("QuoteResponse")), ...commonErrors },
    } },
    "/bookings": { post: {
      tags: ["04. Reserve & book"], operationId: "createLivePostpaidBooking", summary: "10. Confirm postpaid booking", description: "Confirms a CRS booking against the partner's admin-configured postpaid credit line; it does not charge a card or collect checkout payment. Collect/complete payment in the partner's own checkout before confirmation. Use a stable checkoutReference for safe retries. Requires booking permission, an active hold/quote, and sufficient remaining credit.", security: [secured], requestBody: jsonBody(ref("BookingRequest"), "Passenger and trip references from the preceding hold and quote steps."),
      responses: { "201": success("Booking confirmed; save data.id (booking ID) and data.pnr.", ref("BookingResponse")), ...commonErrors },
    } },
    "/bookings/{id}": { get: {
      tags: ["05. Booking & ticket"], operationId: "getLivePartnerBooking", summary: "11. Get own booking status", description: "Only bookings created by the authenticated partner are visible. Includes cancellation status and partner-checkout refund amount when present.", security: [secured], parameters: [pathId("id", "Booking ID returned by Confirm postpaid booking.")],
      responses: { "200": success("Partner-owned booking and cancellation summary.", ref("BookingResponse")), ...commonErrors },
    } },
    "/bookings/{id}/ticket": { get: {
      tags: ["05. Booking & ticket"], operationId: "getLivePartnerTicket", summary: "12. Get own issued ticket and PNR", description: "Returns only this partner's ticket and passenger names/seats. A ticket is available only after CRS booking confirmation and ticket issuance.", security: [secured], parameters: [pathId("id", "Booking ID returned by booking confirmation.")],
      responses: { ...commonErrors, "200": success("Issued production ticket.", ref("TicketResponse")), "409": errorResponse("Ticket has not been issued or booking is not ticketed.") },
    } },
    "/bookings/{id}/cancellations": { post: {
      tags: ["06. Cancellation & refunds"], operationId: "requestLiveBookingCancellation", summary: "13. Request booking cancellation", description: "Creates a cancellation request for operator review. HTTP 202 means accepted for review; it does not mean the ticket is cancelled or a refund is complete. After operator approval, reconcile any checkoutRefundPaise through the partner's checkout. Requires Admin cancellation permission.", security: [secured], parameters: [pathId("id", "Booking ID returned by confirmation; must belong to this partner.")], requestBody: jsonBody(ref("CancellationRequest"), "Reason must be 5–200 characters."),
      responses: { "202": success("Cancellation request accepted for operator review.", ref("CancellationResponse")), ...commonErrors },
    } },
    "/bookings/{id}/cancellation-quotes": { post: {
      tags: ["06. Cancellation & refunds"], operationId: "quoteLivePartnerCancellation", summary: "14. Get current cancellation quote", description: "Calculates the full-booking refund/retained amount from the current operator and accounting policies. Quote expires at expiresAt. Requires Admin cancellation permission and a confirmed, eligible booking. Partial cancellation is not supported.", security: [secured], parameters: [pathId("id", "Booking ID returned by confirmation.")], requestBody: jsonBody({ type: "object", additionalProperties: false, properties: {} }, "No request fields are required."),
      responses: { "200": success("Current cancellation quote in INR paise.", ref("CancellationQuoteResponse")), ...commonErrors },
    } },
    "/bookings/{id}/refund": { get: {
      tags: ["06. Cancellation & refunds"], operationId: "getLivePartnerRefundStatus", summary: "15. Check cancellation/refund status", description: "Read-only status for the authenticated partner's own postpaid booking. A partner checkout refund is coordinated by the partner after operator approval; this endpoint does not initiate a payment or refund.", security: [secured], parameters: [pathId("id", "Booking ID returned by confirmation.")],
      responses: { "200": success("Booking, cancellation and refund status.", ref("RefundStatusResponse")), ...commonErrors },
    } },
    "/reschedule": { post: {
      tags: ["07. Other capabilities"], operationId: "rescheduleLivePartnerBooking", summary: "16. Reschedule booking (unavailable)", description: "Rescheduling is not enabled for production partners. This endpoint is listed for capability parity and always returns PRODUCTION_RESCHEDULE_UNAVAILABLE (501). Contact the operator for manual assistance.", security: [secured], responses: { "501": errorResponse("Live rescheduling is not available."), "401": errorResponse("Production credential is missing or unavailable."), "403": errorResponse("Source IP is not allowed.") },
    } },
    "/wallet": { get: {
      tags: ["07. Other capabilities"], operationId: "getLivePartnerWallet", summary: "17. Partner wallet (unavailable)", description: "API partners do not have a wallet. Postpaid credit and settlement receipts are managed by Admin. This endpoint always returns PRODUCTION_PARTNER_WALLET_UNAVAILABLE (501).", security: [secured], responses: { "501": errorResponse("A partner wallet is not available."), "401": errorResponse("Production credential is missing or unavailable."), "403": errorResponse("Source IP is not allowed.") },
    } },
  },
};
