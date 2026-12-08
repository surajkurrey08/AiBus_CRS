# Vehicle Owner Panel

This React workspace has its own sign-in, refresh cookie and production bundle. It shares the CRS backend through the same-origin `/api` proxy.

## Current owner panel scope

The owner application exposes only Dashboard, My Vehicles & Photos, Fleet Safety,
Vehicle Documents, Routes & Today's Operations, My Vehicle Bookings, the five
source-statement report categories, Owner API Connections, SOS, notifications and
profile. Removed module URLs fall back to an allowed owner page; their components
are no longer imported into the owner application. Shared backend records and
operator/Admin workflows are retained.

Owner SOS uses the existing incident creation API with a simplified problem form
and recent-case status list. Dispatch, repair/provider management, driver shift
login, team management, tutorials, ratings, cache refresh, expenses, fuel, tyres,
profitability and standalone tracking screens are not exposed by the owner app.
Owner booking creation and the dedicated Admin-team urgent SOS/call queue remain
planned work; the current booking screen is view-only. This navigation cleanup
does not claim to implement those remaining workflows.

## Local use

Start the CRS backend and run `npm run dev:owner` from the repository root. The panel opens at `http://127.0.0.1:5177`. The proxy targets `http://127.0.0.1:4000` by default. Set `VITE_API_TARGET` if the backend uses another address. Set backend `OWNER_WEB_ORIGIN` if the browser origin differs from the default.

Owner accounts are created only in **Admin ? Owners ? Create Owner Account**. Operators cannot create logins or change vehicle ownership. The Admin form accepts passwords of at least four characters and provides a visibility toggle.

Owners view vehicles and photos in **My Vehicles**; vehicle creation is performed by an authorized operator. In **Operator Connections**, owners can search approved operators, select approved vehicles, and send a request. The operator receives an in-app notification under **Owners**. Requests expire after seven days. A request can also generate an invitation link, bound to that operator; regenerating it invalidates the old link. Links are single-use invitations, not reusable external API credentials.

Operators open **Owners ? Connection requests** or paste the link/code into **Preview Connection**, review owner details and selected vehicles, and **Accept & Connect** or reject. Empty-fleet connections are allowed. Only selected vehicles are shared, and new vehicles require an explicit owner sharing action. One vehicle can have only one active operating assignment.

In **Vehicle Master > Add Vehicle**, operators select an enabled connected owner and upload one to eight JPEG, PNG or WebP photos (up to 5 MB each). The owner must grant both `vehicles:submit` and `photos:manage`. This delegation allows the new vehicle to be linked immediately to that owner and operator, with photos visible in both panels and the operator's owner directory. Vehicle creation and owner profile/photo updates are saved immediately; Admin vehicle approval is not required. Existing Pending vehicle flags do not block sharing/scheduling, while recorded ownership rejections and safety holds still do. Repeated submission of the same creation request does not create duplicate vehicles. Existing registrations must be reviewed rather than duplicated. The older **Add vehicle for owner** submission flow retains owner confirmation, followed by automatic vehicle creation without Admin review.

Owners can release a single vehicle or disconnect an operator. New trip scheduling stops immediately. Unfinished trips or emergency reservations keep release/disconnection pending; after resolving them, the owner selects **Finish vehicle release** / **Finish Disconnection**. Historical trips, bookings, payments and settlements are retained. Admin can suspend/resume an accepted connection from the owner detail screen.

Owner trips/bookings are view-only. Booking Counter, booking creation, cancellation and refund requests are not owner permissions. Operators create routes, schedules, fares and bookings. Existing maintenance, compliance, GPS and emergency tools remain available; an operating operator cannot bypass a recorded accident/inspection safety hold by marking a vehicle Active.

New trips retain an immutable owner-profile snapshot. Older trip access uses recorded fleet ownership or assignment dates, not the current vehicle owner.

## Owner API Connections

The owner can generate/rotate a seven-day invitation code under **Owner API
Connections**. A verified operator pastes it into **Owners → Owner API Plugin**,
previews only the owner's name/company and requests permission. The primary
owner selects vehicles and connection permissions before approving operator access. Invitations
are hashed, shown once, can be expired and do not authorize access. Each
owner/operator pair has one connection. Existing owner-initiated invitations
remain compatible and represent the owner's explicit consent.

Connections use existing authenticated CRS sessions, not browser-stored permanent
API secrets. Separate external server-to-server API keys are not part of this
release. Disable blocks normal vehicle access/changes and new scheduling;
enable restores the selected permissions. Revoke requires fresh approval and
uses the existing safe disconnection workflow. Outstanding journeys and
emergency reservations prevent final vehicle detachment. Normal access remains
blocked while revoked. A separate audited completion endpoint allows only an
already-running/arrived trip to be marked completed; future trips need owner
re-authorization or Admin intervention. No bookings or financial records are
deleted by disable/revoke.

Native operator resource routes enforce scoped permissions too. Aggregate
financial reports fail closed when they include a restricted owner connection;
per-owner published statements remain available through existing report flows.
Legacy shared vehicles without a connection still require the reviewed migration
below. Last activity is recorded for authorized resource access, not list polling.

Before rollout run the reviewed index procedure (`npm run indexes -w backend`)
to create the unique `OwnerConnectionInvitation.ownerProfileId` index. The API
returns a setup error if the required uniqueness indexes are missing. Production
database changes are not applied automatically by this feature work.

## Existing data and indexes

Run from the repository root. The readiness command is read-only by default:

```powershell
npm run owner:connections:check -w backend
```

Review duplicate-registration and assignment conflicts before applying. With the backend stopped and a database backup, apply the migration using the active platform administrator's MongoDB user ID:

```powershell
npm run owner:connections:check -w backend -- --apply --actor-id=ADMIN_USER_OBJECT_ID
npm run indexes -w backend
npm run build -w backend
```

Migration preserves existing operating relationships as connections, links legacy owner accounts/profiles and assignments, reserves normalized registrations, removes old owner booking permissions, and snapshots historical trip ownership where its recorded fleet owner identifies the owner. It does not change passwords, bookings, PNRs, payments or settlements. Apply uses replica-set transactions and can be repeated. Ambiguous ownership/registration conflicts must be reconciled rather than automatically merged.

For a fresh database, deploy indexes before accepting connections/vehicles. Missing required uniqueness indexes return an explicit setup error. Custom operator frontends can set `VITE_OPERATOR_PORTAL_ORIGIN` in the owner frontend build; defaults are `http://127.0.0.1:5173` locally and `https://bookmybus.pro` in production.

## Hosting

Build with `npm run build -w owner`. The production web image already contains the resulting `owner/dist` bundle and routes `owner.bookmybus.pro` to it. For a live rollout, configure DNS, a TLS certificate covering that hostname, and the VPS edge proxy to pass the original hostname through to the web gateway. Configure `OWNER_WEB_ORIGIN=https://owner.bookmybus.pro` in the backend's private environment. For another domain, update both the gateway host mapping and backend origin.

Apply the normal reviewed index procedure before rollout. This release adds an owner-account unique index and vehicle and trip owner lookup indexes. Existing owner relationships require the reviewed connection migration described above.
