# HACKSTAGE API Contract v1

**Status:** Implemented endpoints are listed below. Routes marked as future are not currently exposed.
**Base path:** `/api/v1`
**Transport:** JSON over HTTP
**Database:** MySQL 8.0+, InnoDB, UTF8MB4
**ORM/migrations:** SQLAlchemy 2.0 and Alembic

Frontend and backend use this document as the integration contract. IDs are UUIDs serialized as strings. Database-specific representations never appear in JSON.

## Authentication and response format

`POST /auth/login` accepts `{ "email": "…", "password": "…" }` and may authenticate either `USER` or `ADMIN`. `POST /admin/auth/login` is also available for the admin portal and rejects USER accounts. Login responses contain `access_token`, `refresh_token`, `token_type`, `expires_in`, and a `user` object with `id`, `email`, and `role`. The frontend keeps the refresh token in `sessionStorage` and the access token in memory; no token is placed in a URL.

| Method | Path | Access |
|---|---|---|
| POST | `/auth/register` | Public, USER only, HTTP 201 with the same token response as login |
| POST | `/auth/login` | Public; returns the account role |
| GET | `/auth/me` | USER |
| POST | `/auth/refresh` | USER refresh token |
| POST | `/auth/logout` | USER refresh token; HTTP 204 |
| POST | `/admin/auth/login` | Public; ADMIN only |
| GET | `/admin/auth/me` | ADMIN |
| POST | `/admin/auth/refresh` | ADMIN refresh token |
| POST | `/admin/auth/logout` | ADMIN refresh token; HTTP 204 |

`POST /auth/register` accepts only `email`, `username` (3–32 ASCII letters, digits or underscores) and `password` (12–128 characters). The server creates a USER, profile and refresh session atomically. Duplicate email or username returns 409, invalid input including a role returns 422, and excessive requests return 429.

Logout revokes the refresh session. An already issued access JWT remains valid until its short expiry, while each request checks the account is active and loads its current role from MySQL.

Most successful responses use `{ "success": true, "data": ..., "meta": {} }`. A paginated `data` value contains `items`, `total`, `page`, `limit`, and `total_pages`. Authentication responses are top-level token objects. HTTP 204 responses have no body. Errors use `{ "success": false, "error": { "code": ..., "message": ..., "details": [...] } }`.

List endpoints accept `page` (minimum 1) and `limit` (maximum 100). Results have stable ordering. Dates sent to the API must include a UTC offset; dates are normalized to UTC for storage and returned with an explicit UTC offset.

Health checks are unauthenticated and do not require MySQL:

| Method | Path | Response |
|---|---|---|
| GET | `/health` | `{ "status": "ok", "application": "…" }` |
| GET | `/api/v1/health` | `{ "status": "ok", "version": "1.0.0" }` |

## Festival map and locations

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | `/locations` | Authenticated | Lists locations; USER sees active rows, ADMIN may filter by `category`, `is_active`, and `search` |
| GET | `/locations/{location_id}` | Authenticated | Location details |
| POST | `/locations` | ADMIN | Creates a map location and its category-specific row in one transaction |
| PATCH | `/locations/{location_id}` | ADMIN | Updates a location and synchronizes its category row |
| DELETE | `/locations/{location_id}` | ADMIN | Soft-deactivates the location; linked content is retained |

Categories: `STAGE`, `RESTAURANT`, `BAR`, `TOILET`, `MEDICAL`, `ENTRANCE`, `PARKING`, `INFO_POINT`, `OTHER`. Location fields are `name`, `description`, `category`, `latitude`, `longitude`, `icon`, `icon_color`, `is_active`, and optional `metadata`. Coordinates are decimal degrees; latitude is limited to ±85 and longitude to ±180.

## Restaurants and menus

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | `/restaurants` | Authenticated | USER sees active restaurants; ADMIN sees all and may filter/search |
| GET | `/restaurants/{restaurant_id}` | Authenticated | Restaurant details, including linked `location_id` |
| POST | `/restaurants` | ADMIN | Creates the restaurant and its map location together |
| PATCH | `/restaurants/{restaurant_id}` | ADMIN | Updates restaurant details/location and `menu_enabled` |
| DELETE | `/restaurants/{restaurant_id}` | ADMIN | Soft-deactivates restaurant and map location |
| GET | `/restaurants/{restaurant_id}/menu` | Authenticated | USER sees available products only; ADMIN sees all product availability states |
| POST | `/restaurants/{restaurant_id}/menu` | ADMIN | Adds one menu item |
| PUT | `/restaurants/{restaurant_id}/menu` | ADMIN | Atomically replaces a restaurant menu; omitted existing items become unavailable |
| PATCH | `/menu-items/{item_id}` | ADMIN | Updates one menu item |
| DELETE | `/menu-items/{item_id}` | ADMIN | Marks one menu item unavailable |

`Restaurant` responses include `id`, `location_id`, map fields, `restaurant_description`, `image_url`, `price_range`, `opening_hours`, and `menu_enabled`. Menu item fields are `id`, `restaurant_id`, `name`, `description`, `price`, `currency`, `image_url`, `category`, and `is_available`. Example for atomic replacement:

```json
{
  "items": [
    {
      "id": "existing-item-uuid-or-omit-for-new-item",
      "name": "Lentil bowl",
      "description": "Served warm",
      "price": "18.25",
      "currency": "RON",
      "image_url": "https://example.test/lentil-bowl.jpg",
      "category": "Main course",
      "is_available": true
    }
  ]
}
```

Prices are represented as decimal strings and stored in MySQL `DECIMAL(10,2)`. Product image references must be HTTPS URLs. This API has no general media-upload endpoint. Map categories BAR and RESTAURANT are both supported as locations; restaurant/menu records currently attach only to RESTAURANT locations.

## Artists, stages, and performances

Festivals provide the IANA timezone and own their stages and performances. The migration adds one active `HACKSTAGE Festival` in `Europe/Bucharest` and associates existing stages and performances with it. Admins can add further festivals and activate one at a time.

| Method | Path | Access |
|---|---|---|
| GET | `/festivals` | Public; active festivals, paginated |
| GET | `/festivals/active` | Public; current active festival and timezone |
| GET | `/festivals/{festival_id}` | Public; active festival details |
| GET | `/admin/festivals` | ADMIN; all festivals, paginated |
| POST | `/admin/festivals` | ADMIN; create inactive festival |
| PATCH | `/admin/festivals/{festival_id}` | ADMIN; update name/timezone or activate/deactivate |
| GET | `/artists` | Public; active artists |
| GET | `/artists/{artist_id}` | Public; active artist details |
| GET | `/admin/artists` | ADMIN; includes inactive artists |
| POST | `/admin/artists` | ADMIN |
| PATCH | `/admin/artists/{artist_id}` | ADMIN |
| DELETE | `/admin/artists/{artist_id}` | ADMIN; archive/deactivate |
| POST / DELETE | `/artists/{artist_id}/favorite` | USER; add/remove own favorite |
| GET | `/participants/me/favorite-artists` | USER |
| GET | `/stages` | Public; active stages |
| GET | `/stages/{stage_id}` | Public; active stage details |
| GET | `/admin/stages` | ADMIN; includes inactive stages |
| POST | `/admin/stages` | ADMIN; optional `festival_id`, `is_main_stage` |
| PATCH | `/admin/stages/{stage_id}` | ADMIN; may change `is_main_stage` |
| DELETE | `/admin/stages/{stage_id}` | ADMIN; archive/deactivate |
| GET | `/schedule` | Public; published lineup; optional festival-local `day`, `stage_id`, `artist_id`, and `festival_id` filters |
| GET | `/schedule/days` | Public |
| GET | `/schedule/stages` | Public |
| GET | `/schedule/events/{event_id}` | Public; published performance |
| GET | `/performances/current` | Public; current published performances for active festival; paginated |
| GET | `/performances/upcoming` | Public; future published performances for active festival; paginated |
| GET | `/main-stage` | Public; Main Stage, current/upcoming acts and UTC countdown timestamps |
| GET | `/admin/schedule/events` | ADMIN; all statuses, optional `festival_id` filter |
| POST | `/admin/schedule/events` | ADMIN; optional `festival_id` defaults to stage's festival |
| PATCH | `/admin/schedule/events/{event_id}` | ADMIN |
| DELETE | `/admin/schedule/events/{event_id}` | ADMIN; marks CANCELLED |
| POST | `/admin/schedule/events/{event_id}/publish` | ADMIN |
| POST | `/admin/schedule/events/{event_id}/unpublish` | ADMIN |
| GET | `/participants/me/schedule` | USER |
| POST / DELETE | `/participants/me/schedule/{event_id}` | USER; add/remove own schedule entry |

Artist fields include `name`, `description`, `image_url`, `genre`, `social_links`, and `is_active`. The existing artist editor also sends a `photo` data URI in artist metadata; `image_url` remains the hosted image field. Stage rows extend their map location with `festival_id`, `capacity`, `facilities`, `stage_type`, and computed `is_main_stage`; stage active state comes from its map location. `Festival.main_stage_id` stores at most one Main Stage per festival. Stage removal remains a soft archive, preserving dependent performances; changing a referenced stage to a different location category is rejected with HTTP 409. Deactivating a Main Stage through either stage or generic location routes clears its festival pointer and emits `lineup.main_stage_changed`.

Performance create requests retain `artist_id`, `stage_id`, `start_time`, `end_time`, `description`, and `status` (`DRAFT`, `PUBLISHED`, `CANCELLED`) and now accept optional `festival_id`. Omitting it uses the stage's festival. Responses include required `festival_id` and `festival_timezone`. Timestamp inputs must include an offset that matches the festival's IANA timezone at that date; values are stored as UTC `DATETIME` and returned as explicit UTC timestamps. The service rejects inactive artists/stages, cross-festival stage references, non-positive intervals, overlapping performances on a stage, and simultaneous performances by the same artist across festivals. Writes lock the festival row and the affected artist rows before checking conflicts and committing. Favorite artists continue using the existing unique `(user_id, artist_id)` relation; repeated additions are idempotent and users can only change their own rows.

`GET /main-stage` returns `{ festival_id, festival_timezone, now_utc, stage, current, upcoming, seconds_until_next }`; `current` and `upcoming` include artist name/image, stage name, and start/end timestamps. The client can calculate a display countdown from the supplied UTC instants without relying on its own clock. `day` on `/schedule` is interpreted in the selected festival timezone.

The authenticated Friends WebSocket (`POST /friends/ws-ticket`, then `/friends/ws?ticket=...`) also carries lineup events to connected USER accounts: `lineup.performance_created`, `lineup.performance_updated`, `lineup.performance_cancelled`, and `lineup.main_stage_changed`. Each event is `{ "type": "...", "data": { ... } }`. The persisted MySQL change commits before best-effort broadcast; one failed socket does not roll back a schedule update. Delivery is process-local, like the existing Friends connection manager.

## Announcements

| Method | Path | Access |
|---|---|---|
| GET | `/notifications` | Public; currently visible `ALL` announcements only, paginated |
| GET | `/notifications/{notification_id}` | Public; visible `ALL` announcement only |
| GET | `/notifications/me` | USER; currently visible announcements and automated notifications received by caller |
| GET | `/notifications/me/unread` | USER; unread active items |
| GET | `/notifications/me/history` | USER; all persisted items previously delivered to caller, including expired or archived announcements |
| PATCH | `/notifications/{notification_id}/read` | USER; marks caller's own announcement or automated notification read, HTTP 204 |
| POST | `/notifications/read-all` | USER; marks all caller's delivered items read, HTTP 204 |
| GET | `/notifications/preferences` | USER; read own notification preferences |
| PATCH | `/notifications/preferences` | USER; update own notification preferences |
| GET | `/admin/notifications` | ADMIN; all announcement statuses, paginated |
| POST | `/admin/notifications` | ADMIN; create draft, scheduled, or immediately published announcement |
| PATCH | `/admin/notifications/{notification_id}` | ADMIN; update an unpublished announcement or published content/status |
| POST | `/admin/notifications/{notification_id}/publish` | ADMIN; publish immediately |
| POST | `/admin/notifications/{notification_id}/schedule` | ADMIN; requires offset-aware `publish_at` |
| DELETE | `/admin/notifications/{notification_id}` | ADMIN; archives/deactivates |
| GET | `/admin/notifications/{notification_id}/stats` | ADMIN; persisted recipient and read counts |

Announcement fields are `title`, `message`, `type` (`GENERAL`, `SCHEDULE`, `ARTIST`, `WEATHER`, `SAFETY`, `EMERGENCY`), `priority` (`LOW`, `NORMAL`, `HIGH`, `URGENT`), `status` (`DRAFT`, `SCHEDULED`, `PUBLISHED`, `ARCHIVED`), scheduled `publish_at`, actual `published_at` in responses/events, `expires_at`, and `target_user_ids`. Omit `target_user_ids` to target all active USER accounts at publication time; provide 1–500 unique active USER IDs for an explicitly selected audience. Group targeting is not available because the current account model has no group membership. Audience changes are rejected after delivery. Admin responses include the selected IDs; user and public responses expose only `{ "scope": "ALL" | "SELECTED" }`.

Scheduled announcements are changed to `PUBLISHED` by the backend scheduler at or after `publish_at`; they are not visible early. Expired and archived announcements are hidden from active lists. Each delivered audience membership is persisted in `announcement_recipients`; existing announcements and reads remain in MySQL. Read receipts are unique per announcement and user. `GET /notifications/me` is also the offline recovery endpoint: it returns paginated persisted items after reconnect, so the client does not need to rely on socket replay. The `history` endpoint includes prior deliveries even after expiry/archive.

Publishing commits the announcement and recipient rows before any WebSocket send. The backend then sends `announcement.published` to each targeted user currently connected on the authenticated Friends socket. Content edits send `announcement.updated`; deactivation sends `announcement.deactivated`. Events use `{ "type": "…", "data": { "announcement_id", "title", "message", "type", "priority", "published_at", "expires_at", "target" } }`. `target` contains only the audience scope, never private user details. WebSocket failure does not roll back publication; offline clients recover via REST.

The existing Friends socket ticket is reused: `POST /friends/ws-ticket`, then `/friends/ws?ticket=…`. No long-lived JWT is placed in the URL. The socket also delivers the existing Friends and Lineup events.

Automated `Notification` records are separate from admin `Announcement` records and have a unique persistent `event_key`; each `UserNotification` row stores per-user delivery and read state. Smart events are:

- `artist.performance_approaching`: sent once to active users who favorited the artist, if their preference is enabled and the performance is still published, active, and upcoming. Payload data includes artist name/avatar, stage name, `performance_id`, UTC start/end values, festival timezone, and reminder minutes.
- `main_stage.artist_changed`: sent when an active published performance becomes current on the festival's configured Main Stage. Payload includes artist name/avatar, stage name, performance ID, and UTC start/end values.
- `notification.created`: added to the user's persisted inbox for each automated delivery; it carries the notification ID and payload. The specialized event below also carries that ID and drives its popup, so clients can de-duplicate inbox state by `notification_id`.
- `notification.read`: sent to the user's connected sessions after a read operation commits.

`GET /notifications/preferences` returns `announcements`, `artist_performance`, `main_stage`, and `artist_reminder_minutes` (5–120; default 30). `PATCH` accepts any non-empty subset. Announcements switched off remain pending in MySQL and become deliverable if re-enabled before expiry. Artist reminders use the festival's IANA timezone for the human-readable message and include UTC timestamps plus the festival timezone in the payload. Cancelled, inactive, or past performances are excluded.

The application starts a lightweight periodic scheduler with the API. It scans persisted scheduled announcements, upcoming favorites, and current Main Stage performances. Startup immediately checks due work after restarts; uniqueness constraints and row locks prevent duplicate event records and per-user deliveries across competing scheduler workers. Failed or offline WebSocket sends do not lose persisted notifications. The connection manager is in-process; with multiple API instances, DB delivery remains idempotent but socket delivery reaches only connections on the process that runs the scheduler. Use one API worker/instance unless a shared WebSocket broker is added.

## Participants and badges

| Method | Path | Access |
|---|---|---|
| GET | `/participants/me` | USER; own profile; excludes email, role, password, and tokens |
| PATCH | `/participants/me` | USER; own `username`, `full_name` or `display_name`, `bio`, and `preferences` |
| PATCH | `/participants/me/preferences` | USER; own preferences |
| PATCH | `/participants/me/visibility` | USER; update own `profile`, `bio`, and `avatar` visibility booleans |
| POST | `/participants/me/avatar` | USER; multipart field `file`; JPEG, PNG, or WebP up to 5 MB; returns `avatar_url` |
| GET | `/participants/{participant_id}/avatar/{generated_key}` | Public only while profile and avatar visibility are enabled; key must match the current avatar; otherwise 404 |
| DELETE | `/participants/me` | USER; deactivates own account and revokes refresh sessions |
| GET | `/participants` | ADMIN; paginated search by email/name/username, includes email |
| GET | `/participants/{participant_id}` | ADMIN; participant detail |
| GET | `/participants/{participant_id}/public-profile` | Public; ID, username, display name, and visibility-enabled bio/avatar; private profiles return 404 |
| GET | `/participants/by-username/{username}` | Public; same visibility rules as public profile lookup by ID |
| PATCH | `/admin/participants/{participant_id}` | ADMIN; profile, ticket type, and active/suspended status |
| PATCH | `/admin/participants/{participant_id}/status` | ADMIN |
| GET | `/participants/me/activity` | USER; own activity |
| GET | `/participants/me/favorites` | USER |
| GET | `/badges` | Public; active badges |
| GET | `/admin/badges` | ADMIN; all badges |
| POST | `/admin/badges` | ADMIN |
| PATCH | `/admin/badges/{badge_id}` | ADMIN |
| DELETE | `/admin/badges/{badge_id}` | ADMIN; deactivate |
| POST | `/admin/badges/{badge_id}/award` | ADMIN; award to a USER account |
| GET | `/admin/badges/{badge_id}/participants` | ADMIN |
| GET | `/participants/me/achievements` | USER; own awarded badges with award timestamps |
| GET | `/participants/me/favorite-artists` | USER; own active favorite artists |

Profile JSON includes `username`, `full_name` (retained for compatibility), `display_name`, `bio`, `avatar_url`, `preferences`, `visibility`, `created_at`, and `updated_at`. `full_name` and `display_name` are kept synchronized when either is edited. Bio is limited to 500 characters. Default visibility is `{ "profile": true, "bio": true, "avatar": true }`; private profiles are concealed with HTTP 404. Email, role, password hashes, tokens, and live location are never included in public profile responses. USER requests containing role or ticket fields are rejected.

Avatar files are checked by decoding their actual image content, limited to 5 MB and 4096 pixels per side, then re-encoded as JPEG, PNG, or WebP. The server generates an opaque filename and stores files under `UPLOAD_DIR/avatars` (default `backend/uploads/avatars`); database rows contain only the API URL. Unsupported or invalid images return HTTP 422, oversize uploads return HTTP 413, and filesystem failures return a server error without committing the avatar URL. The storage service is isolated for later object-storage replacement. Configure a persistent, non-executable upload directory for deployment.

Ticket type is controlled by an administrator; participants cannot set their own ticket type. Badge awards are written by the backend, VIP requirements are checked server-side, and MySQL enforces one award per user/badge pair. Automatic progress evaluation for friends, likes, posts, or games is not implemented; manual awards are supported.

## Friends

All friend routes require an active `USER` JWT. Search matches username or display name and excludes the caller. A participant is returned with `id`, `username`, and `display_name`; private email is never included. Paginated responses use the common `items`, `total`, `page`, `limit`, `total_pages` envelope.

| Method | Path | Access / behavior |
|---|---|---|
| GET | `/friends/search?q=...` | USER; search by username/display name, `q` length 2–80; paginated |
| POST | `/friends/requests/{user_id}` | USER; send request; HTTP 201 |
| GET | `/friends/requests/incoming` | USER; pending requests addressed to caller; paginated |
| GET | `/friends/requests/outgoing` | USER; pending requests sent by caller; paginated |
| POST | `/friends/requests/{request_id}/accept` | Recipient only; HTTP 200 |
| POST | `/friends/requests/{request_id}/reject` | Recipient only; HTTP 200 |
| DELETE | `/friends/requests/{request_id}` | Either request participant may cancel/withdraw; HTTP 204 |
| GET | `/friends` | USER; accepted friends; paginated |
| DELETE | `/friends/{user_id}` | Either friend may remove the relationship; HTTP 204 |
| POST | `/friends/ws-ticket` | USER; returns `{ "ticket": "…", "expires_in": 60 }` |
| WebSocket | `/friends/ws?ticket=...` | One-use ticket, expires after 60 seconds; ticket is not a long-lived JWT |

Requests return `{ "id", "status", "requester_id", "recipient_id", "created_at", "updated_at", "participant" }`. The participant field is the other party's public participant projection. Errors use the common error envelope: `401` missing/invalid authentication, `403` wrong actor for an operation, `404` unavailable participant/request/friendship, `409` duplicate, inverse pending, already-friends, or no-longer-pending conflict, and `422` self-request/invalid input.

MySQL stores one canonical record per unordered pair, protected by a UNIQUE constraint. Request/accept/reject/cancel/remove transitions are locked and committed transactionally. A rejected or cancelled row can be reused for a later request; the table represents current relationship state, not an immutable event history. Incoming/outgoing lists query persisted pending rows, so offline users can retrieve requests when they return.

WebSocket events are JSON objects `{ "type": "friends.…", "data": { "request_id", "requester_id", "recipient_id", "status", "updated_at" } }`. Supported types are `friends.request_received`, `friends.request_accepted`, `friends.request_rejected`, `friends.request_cancelled`, and `friends.friend_removed`. Events are delivered only to the other participant involved in the transition. A user obtains a short-lived ticket over authenticated REST, then opens the socket; tickets are random, hashed in MySQL, single-use, and bound to an active USER. Clients may send `{ "type": "ping" }` and receive `{ "type": "pong" }`; other client messages close the socket. Relationship state is persisted; transient socket event delivery is not queued. The connection manager is in-memory and supports one backend process only. With multiple workers/instances, a shared broker will be needed.

### Live Friends GPS locations

GPS sharing is explicitly enabled by the participant in the browser. The browser sends actual Geolocation API coordinates only through the authenticated one-use-ticket Friends WebSocket. The backend derives the sender identity from the ticket, validates latitude, longitude and accuracy, and routes updates only to currently accepted friends. GPS values are never written to MySQL. The in-memory service expires a location after 90 seconds and rate-limits updates to one every two seconds. A five-second sweeper emits one `friend.location.offline` invalidation after expiry; the delay after the 90-second TTL is therefore at most five seconds under normal operation.

| Method | Path | Access | Behavior |
|---|---|---|---|
| GET | `/friends/locations` | USER | Current unexpired positions of accepted friends |
| POST | `/friends/ws-ticket` | USER | Existing one-use ticket for Friends WebSocket |
| WebSocket | `/friends/ws?ticket=…` | USER ticket | Existing socket, also carrying authorized GPS updates |

Client events: `friends.locations.request` requests an authorized snapshot; `location.share.start` declares the browser user's opt-in; `location.update` carries `{ latitude, longitude, accuracy }`; `location.share.stop` immediately removes the sender's live point. Server events: `friends.locations.snapshot` contains authorized current positions; `friend.location.update` is sent only to accepted friends; `friend.location.offline` carries `{ user_id, updated_at }` and removes a point; `location.share.status` reports the sender's sharing state. Offline and friendship-removal timestamps let clients reject older updates or snapshots that race with removal. Friendship removal sends one `friends.friend_removed` event with `{ user_id, updated_at }` to each former friend, and clients refresh the authorized snapshot.

The location store is process memory only. A server restart clears all shares; more than one backend instance cannot share location state or route events between processes without a shared ephemeral broker. Location data is not included in public profiles or unrelated REST responses.

## Community feed

| Method | Path | Access |
|---|---|---|
| GET | `/social/feed` | Public; published posts |
| POST | `/social/posts` | USER; creates a PENDING post |
| GET | `/social/posts/{post_id}` | Public; published post |
| DELETE | `/social/posts/{post_id}` | Post owner or ADMIN; marks removed |
| POST / DELETE | `/social/posts/{post_id}/like` | USER; like/unlike |
| POST | `/social/reports` | USER; report a published post |
| GET | `/admin/social/posts` | ADMIN; pending, published, and hidden posts |
| POST | `/admin/social/posts/{post_id}/moderate?status=...` | ADMIN; status is PENDING, PUBLISHED, HIDDEN, or REMOVED |
| GET | `/admin/social/reports` | ADMIN |
| PATCH | `/admin/social/reports/{report_id}` | ADMIN |

Posts contain text and an optional HTTPS `image_url`. Reports contain `post_id` and `reason`. There is no upload service or comments API; neither local browser storage nor base64 image data is the server-side source of truth.

## Admin settings, dashboard, and activity

| Method | Path | Access |
|---|---|---|
| GET | `/admin/settings` | ADMIN; stored settings by key |
| PUT | `/admin/settings/{key}` | ADMIN; body `{ "value": { ... } }` |
| GET | `/admin/dashboard` | ADMIN; database-computed participant, location, restaurant, artist, stage, announcement, and badge counts |
| GET | `/admin/analytics/overview` | ADMIN; same current aggregate counts |
| GET | `/admin/activity` | ADMIN; recent persisted activity |
| POST | `/admin/activity` | ADMIN; records a dashboard activity message |

The dashboard frontend stores festival settings under `festival_config` and Festival Wall settings under `feed_wall`. Activity entries are written to MySQL after the associated action succeeds.

## MySQL implementation notes

- MySQL 8.0+ is the official database; use `mysql+pymysql` and `charset=utf8mb4`.
- Tables use InnoDB and UTF8MB4. Alembic is the only supported schema migration mechanism.
- UUIDs use `BINARY(16)` internally and UUID strings in JSON.
- Foreign keys and unique constraints enforce relationships and duplicate prevention. Frequently filtered and joined columns are indexed.
- Prices use SQLAlchemy `Numeric` / MySQL `DECIMAL` and Python `Decimal`.
- MySQL `DATETIME` has no timezone; the application normalizes datetimes to UTC and serializes them with an explicit offset.
- Structured settings and metadata use MySQL `JSON`. Map coordinates use decimal numeric columns; no PostGIS, PostgreSQL arrays, JSONB, or PostgreSQL-specific SQL is required.
- Paginated lists use bounded `LIMIT`/`OFFSET`; multi-row menu replacement is one database transaction.
- Migrations `20261212_01` through `20261212_11` are additive. No migration should be applied to a database before reviewing its target and current Alembic revision.

## Not implemented in this integration

Password reset, comments, reviews, games, map-layer management, and analytics beyond the overview counts are not exposed by the current backend. REST functionality above does not depend on these planned modules. Friends, Live GPS and lineup events share the existing authenticated Friends WebSocket.

The following routes remain in the original v1 roadmap and are **not currently exposed**. They are listed to preserve the planned API surface; clients must not call them until they are implemented and added to the live OpenAPI document.

| Planned area | Planned routes (not implemented) |
|---|---|
| Authentication | `POST /auth/forgot-password`, `POST /auth/reset-password`, `PATCH /auth/me/password`, `GET /auth/sessions`, `DELETE /auth/sessions/{sessionId}` |
| Festival maps and layers | `GET /maps`, `GET /maps/{mapId}`, `GET /maps/{mapId}/layers`, `GET /maps/{mapId}/points`, `POST /admin/maps`, `PATCH /admin/maps/{mapId}`, `DELETE /admin/maps/{mapId}`, `POST /admin/maps/{mapId}/layers`, `PATCH /admin/maps/layers/{layerId}`, `DELETE /admin/maps/layers/{layerId}`, `POST /admin/maps/{mapId}/points`, `PATCH /admin/maps/points/{pointId}`, `DELETE /admin/maps/points/{pointId}`, `POST /admin/maps/{mapId}/publish` |
| Entertainment and games | `GET /entertainment/feed`, `GET /entertainment/activities`, `GET /entertainment/activities/{activityId}`, `POST /entertainment/activities/{activityId}/participate`, `GET /entertainment/leaderboard`, `GET /entertainment/me`, `POST /entertainment/me/check-ins`, `GET /entertainment/me/achievements`, `POST /admin/entertainment/activities`, `PATCH /admin/entertainment/activities/{activityId}`, `POST /admin/entertainment/activities/{activityId}/publish`, `DELETE /admin/entertainment/activities/{activityId}`, `POST /admin/entertainment/achievements`, `PATCH /admin/entertainment/achievements/{achievementId}`, `GET /admin/entertainment/participation` |
| Social follows | `POST /social/users/{participantId}/follow`, `DELETE /social/users/{participantId}/follow` |
| Media | `POST /media/uploads`, `POST /media/uploads/{uploadId}/complete`, `GET /media/{mediaId}`, `DELETE /media/{mediaId}`, `GET /admin/media` |
| Content pages | `GET /content/pages`, `GET /content/pages/{slug}`, `GET /content/sections`, `POST /admin/content/pages`, `PATCH /admin/content/pages/{pageId}`, `DELETE /admin/content/pages/{pageId}`, `POST /admin/content/pages/{pageId}/publish`, `POST /admin/content/pages/{pageId}/unpublish`, `POST /admin/content/sections`, `PATCH /admin/content/sections/{sectionId}` |
| Admin access management | `GET /admin/users`, `POST /admin/users`, `GET /admin/users/{userId}`, `PATCH /admin/users/{userId}`, `DELETE /admin/users/{userId}`, `GET /admin/roles`, `POST /admin/roles`, `PATCH /admin/roles/{roleId}`, `GET /admin/permissions`, `GET /admin/audit-logs` |
| Detailed analytics | `GET /admin/analytics/participants`, `GET /admin/analytics/website`, `GET /admin/analytics/entertainment`, `GET /admin/analytics/notifications`, `GET /admin/analytics/schedule`, `GET /admin/analytics/maps` |

## Verification status

- **IMPLEMENTED:** routes marked as implemented above are present in the running FastAPI OpenAPI schema. This label does not by itself mean that every browser flow has been verified.
- **TESTED:** on 12 December 2026, MySQL 8.0.46 had separate-schema integration verification through `20261212_08`; this lineup change was validated with SQLite API tests and offline MySQL DDL generation for upgrade/downgrade. `hackstage` remains at `20261212_07` and was not changed. The other existing test schemas belong to AutoFlow, so no live HACKSTAGE migration was applied.
- **PARTIALLY TESTED:** browser checks covered invalid login and redirects from protected ADMIN/USER pages when logged out. Successful existing-account login and browser CRUD were not tested because valid account credentials were not available.
- **NOT IMPLEMENTED:** the roadmap routes in the preceding table are not part of the running OpenAPI contract and must not be called by clients.
