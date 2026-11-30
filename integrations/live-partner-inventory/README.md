# AIBUS live partner inventory API

The production API returns currently sellable bus and car inventory for operators granted in Admin. Approved partners can also use postpaid booking and cancellation when Admin grants the corresponding permissions.

## Postpaid booking and settlement

1. In **Configure production access**, set the agreed credit limit in paise and grant the required write permissions. Booking and cancellation permissions are off by default.
2. Find a sellable trip. Call `POST /trips/{id}/holds` with the seat numbers, then `POST /trips/{id}/quotes` with the same seats and the returned hold ID.
3. After checkout on the partner's system, call `POST /bookings` with the trip ID, hold ID, quote ID, passenger information and a stable checkout reference. Retry an uncertain confirmation with the same body and reference. Read booking status with `GET /bookings/{id}`.
4. Request cancellation with `POST /bookings/{id}/cancellations`. The operator reviews and approves with a current CRS cancellation quote. After approval, use the returned booking status and `checkoutRefundPaise` to reconcile the refund through the partner's checkout.
5. After funds arrive, Admin can use **Record settlement receipt** with the booking ID, bank reference and amount in paise. Use one reference per booking receipt. A cancellation for previously received funds can create a partner payable for manual settlement.

Swagger POST operations act on live CRS records. Use an agreed test trip and partner account for production verification.

## Access setup

An AIBUS administrator opens **Admin → API Partners → partner → Configure production access**, selects **Enabled**, chooses one or more approved operators, and saves with the required review reason and password. The administrator then selects **Issue or rotate production credential** and securely delivers the one-time `aicar_live_…` value to the partner's backend. Sandbox credentials do not work on this API.

Disabling production access revokes the current credential. Suspending access blocks it immediately while retaining the reviewed settings. Changing allowed operators affects the next API request. An optional IP allowlist must contain the partner backend's public outbound IP.

## Search trips

Open production Swagger at `https://partner.bookmybus.pro/api/v1/live/docs/`. Click **Authorize** and paste the production credential without the `Bearer` prefix. Open **Search live trips**, click **Try it out**, enter the route and date, then click **Execute**. Swagger keeps authorization in memory for the current page. If IP locking is enabled, browser requests must come from an allowed outbound IP.

`GET https://partner.bookmybus.pro/api/v1/live/trips/search`

Required query parameters:

| Parameter     | Meaning                                    |
| ------------- | ------------------------------------------ |
| `source`      | Exact active route source name in CRS      |
| `destination` | Exact active route destination name in CRS |
| `journeyDate` | Future travel date, `YYYY-MM-DD`           |
| `vehicleType` | `all`, `bus`, or `car`; defaults to `all`  |
| `page`        | Page number; defaults to 1                 |
| `limit`       | Results per page, 1–100; defaults to 25    |

Example:

```bash
curl --get 'https://partner.bookmybus.pro/api/v1/live/trips/search' \
  --header "Authorization: Bearer ${AIBUS_LIVE_TOKEN}" \
  --data-urlencode 'source=Pune' \
  --data-urlencode 'destination=Mumbai' \
  --data-urlencode 'journeyDate=2030-11-20' \
  --data-urlencode 'vehicleType=all'
```

Keep `AIBUS_LIVE_TOKEN` in the partner's server-side secret store. Do not put it in a browser app, source control, logs, or support messages. The API never returns the credential.

Responses use `{ "data": [...], "meta": { "page", "limit", "total" } }`. Each trip includes operator name, vehicle type/category, route and stops, departure/arrival, bookable seats, live availability, and fares in integer INR paise. Seat states reflect current CRS state; expired holds are treated as available. Registration numbers, crew details, customer data and internal booking records are omitted. A successful empty result includes `meta.emptyReason`: `NO_ACTIVE_ROUTE_MATCH` or `NO_PUBLISHED_TRIPS_MATCH`.

## Troubleshooting

Errors use `{ "error": { "code", "message", "requestId" } }` and include the `X-Request-ID` response header. Send the request ID to AIBUS support; never send the credential.

| Error code                           | What to check                                                                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PRODUCTION_CREDENTIAL_REQUIRED`     | Include the Authorization header.                                                                                                                                   |
| `PRODUCTION_CREDENTIAL_FORMAT`       | Use `Authorization: Bearer aicar_live_…` exactly as issued.                                                                                                         |
| `PRODUCTION_ACCESS_UNAVAILABLE`      | Credential may be wrong, revoked or rotated; or the partner may not be approved/active with Production Access enabled. Ask the administrator to check API Partners. |
| `PRODUCTION_IP_NOT_ALLOWED`          | Add the request server's public outbound IP to the partner's Admin allowlist.                                                                                       |
| `NO_ACTIVE_ALLOWED_OPERATORS`        | Admin-selected operators may be suspended or blocked for sales. Ask the administrator to review the allowlist.                                                      |
| `PRODUCTION_PARTNER_RATE_LIMIT`      | Wait and retry; the message gives the partner's configured requests/minute limit.                                                                                   |
| `VALIDATION_ERROR` / `INVALID_ROUTE` | Correct the query field named in the error. City names must match CRS route names and source/destination must differ.                                               |
| `LIVE_SEARCH_SCOPE_TOO_LARGE`        | Narrow the search by route or date; the query matched over 500 eligible trips.                                                                                      |
| `RATE_LIMITED`                       | The API gateway's source-IP limit was exceeded. Wait and retry.                                                                                                     |

`NO_ACTIVE_ROUTE_MATCH` and `NO_PUBLISHED_TRIPS_MATCH` are successful empty results, not errors. Verify route spelling/date, operator selection, trip publication, active vehicle/route, future departure time, and that sales are open in CRS.

## Production verification checklist

1. In **Admin → API Partners**, open the approved partner. Under **Configure production access**, select **Enabled** and choose only the operators the partner may access. Record the review with your current Admin password.
2. Confirm the saved status and operator count. Use the partner's current production credential or issue one using **Issue or rotate production credential**. Save the credential securely when it appears. Rotation replaces the existing credential.
3. In CRS, find a future trip with booking open for an allowed operator. Record its exact source and destination names, journey date, departure time, fare and available seat count.
4. Open [Production Swagger](https://partner.bookmybus.pro/api/v1/live/docs/) after the Swagger update is deployed. Select **Authorize**, paste the production credential as issued, and select **Search live trips → Try it out**. Enter the CRS route and date, choose the vehicle type and click **Execute**.

| Check | Expected result |
| --- | --- |
| Known open car trip with `vehicleType=car` | HTTP 200. The operator, trip, fare and available seats match CRS. |
| Known open bus trip with `vehicleType=bus` | HTTP 200 with the matching bus trip. Mark this check pending if no eligible bus trip exists. |
| Same route and date with `vehicleType=all` | HTTP 200 with all eligible bus and car trips in scope. |
| Route and date with inventory only from a non-allowed operator | HTTP 200 with empty `data`. Check `meta.emptyReason`. |
| Invalid journey date | HTTP 400 with `VALIDATION_ERROR` if the request reaches the API. Swagger may block invalid input before sending it. |
| Valid query after **Authorize → Logout** | HTTP 401 with `PRODUCTION_CREDENTIAL_REQUIRED`. |

Repeat the valid search from the partner's backend to verify its integration. With IP locking enabled, allow the outbound IP of each client that needs access. For failed requests, capture the HTTP status, `error.code` and `requestId`. Redact the Authorization header when sharing Swagger output or its generated curl command.

After verifying read access, use the postpaid checklist above with a designated test trip. Use the sandbox API to test gateway payments.

## Legacy car-only endpoint

Existing clients may continue to use `GET /api/v1/live-car/trips/search` with the same credential and query parameters. It returns car trips only. New integrations should use `/api/v1/live/trips/search`.
