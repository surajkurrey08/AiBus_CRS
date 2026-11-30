# AIBUS live partner inventory API

This production API is a **read-only CRS inventory feed**. It returns currently sellable trips and seat availability for operators that an administrator explicitly selected for the API partner. It supports buses and cars. It does not create bookings or holds, and it does not expose passenger or booking records.

## Access setup

An AIBUS administrator opens **Admin → API Partners → partner → Configure production access**, selects **Enabled**, chooses one or more approved operators, and saves with the required review reason and password. The administrator then selects **Issue or rotate production credential** and securely delivers the one-time `aicar_live_…` value to the partner's backend. Sandbox credentials do not work on this API.

Disabling production access revokes the current credential. Suspending access blocks it immediately while retaining the reviewed settings. Changing allowed operators affects the next API request. An optional IP allowlist must contain the partner backend's public outbound IP.

## Search trips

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

## Legacy car-only endpoint

Existing clients may continue to use `GET /api/v1/live-car/trips/search` with the same credential and query parameters. It returns car trips only. New integrations should use `/api/v1/live/trips/search`.
