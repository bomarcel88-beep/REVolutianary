\# FESTIVAL PLATFORM — API CONTRACT v1.0



\*\*Status:\*\* Baseline  

\*\*Version:\*\* 1.0  

\*\*API Prefix:\*\* `/api/v1`  

\*\*Protocol:\*\* HTTPS / REST  

\*\*Format:\*\* JSON  

\*\*Authentication:\*\* JWT / Secure Sessions  

\*\*Realtime:\*\* WebSocket  

\*\*Documentation:\*\* OpenAPI 3.1  

\*\*Database:\*\* MySQL 8.0+



\---



\# 1. PLATFORM ARCHITECTURE



The platform consists of three integrated applications:



1\. Administration Dashboard — private festival management.

2\. Public Festival Website — public information and entertainment.

3\. Participant Platform — participant accounts, profiles, preferences and interactive experiences.



All applications communicate with one centralized backend and database.



\# 2. AUTHENTICATION — `/auth`



| Method | Endpoint | Description | Access |

|---|---|---|---|


| POST | `/auth/login` | Login | Public |

| POST | `/auth/logout` | Revoke refresh session | USER refresh token |

| POST | `/auth/refresh` | Rotate refresh token | USER refresh token |

| POST | `/auth/forgot-password` | Request password reset | Public |

| POST | `/auth/reset-password` | Reset password | Public |

| GET | `/auth/me` | Current authenticated USER | USER |

| PATCH | `/auth/me/password` | Change password | Authenticated |

| GET | `/auth/sessions` | List active sessions | Authenticated |

| DELETE | `/auth/sessions/{sessionId}` | Revoke session | Authenticated |
| POST | `/admin/auth/login` | Admin login | Public |
| POST | `/admin/auth/logout` | Revoke admin refresh session | Admin refresh token |
| POST | `/admin/auth/refresh` | Rotate admin refresh token | Admin refresh token |
| GET | `/admin/auth/me` | Current administrator | Admin |

Public registration is not available. Accounts are provisioned through controlled internal workflows.




### Authentication endpoint payloads

`POST /auth/login` and `POST /admin/auth/login` accept `email` and `password`. They return the token fields at the top level, as specified by the authentication flow in this implementation:

```json
{
  "access_token": "jwt-access-token",
  "refresh_token": "opaque-refresh-token",
  "token_type": "bearer",
  "expires_in": 1800,
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "role": "USER"

  }
}
```

The `role` value is `USER` for the user portal and `ADMIN` for the administrator portal. The `user` object never contains a password hash. `POST /auth/refresh` and `POST /admin/auth/refresh` accept `{ "refresh_token": "opaque-refresh-token" }` and return the same token response shape after rotation. `POST /auth/logout` and `POST /admin/auth/logout` accept that refresh-token request body and return HTTP 204. Logout revokes the refresh session; an already issued access JWT remains valid until its short expiry. `GET /auth/me` returns the authenticated USER object and `GET /admin/auth/me` returns the authenticated ADMIN object. Authentication errors use generic messages; roles and active status are checked against the database.

These token and current-user bodies are explicit authentication response shapes; other API operations continue to use the standard response envelope below.

### Unified frontend login

`POST /api/v1/auth/login` accepts valid credentials for either role and returns the role from the database. The frontend routes `ADMIN` to `/admin/index.html` and `USER` to `/app/dashboard.html`. The refresh and current-user endpoints remain role-specific: `/api/v1/admin/auth/refresh`, `/api/v1/admin/auth/me` for administrators and `/api/v1/auth/refresh`, `/api/v1/auth/me` for participants. Authorization is enforced by the backend on every protected endpoint.

## 2.1 Locations, restaurants and menus

Location categories are `STAGE`, `RESTAURANT`, `BAR`, `TOILET`, `MEDICAL`, `ENTRANCE`, `PARKING`, `INFO_POINT` and `OTHER`. A restaurant is a one-to-one extension of its `Location`; it is created in the same transaction. Coordinates are decimal latitude/longitude values (latitude -85..85, longitude -180..180). `metadata` and `opening_hours` are JSON objects. Monetary menu prices use decimal strings and SQL `DECIMAL(10,2)`.

| Method | Endpoint | Access | Behavior |
|---|---|---|---|
| GET | `/api/v1/locations` | USER, ADMIN | Paginated; supports `page`, `limit`, `category`, `is_active`, `search`. USER sees active rows only. |
| GET | `/api/v1/locations/{location_id}` | USER, ADMIN | Location details; USER can read active rows only. |
| POST | `/api/v1/locations` | ADMIN | Create a map location. |
| PATCH | `/api/v1/locations/{location_id}` | ADMIN | Update supplied location fields. |
| DELETE | `/api/v1/locations/{location_id}` | ADMIN | Soft delete by setting `is_active=false`; linked records remain. |
| GET | `/api/v1/restaurants` | USER, ADMIN | Paginated; supports `page`, `limit`, `is_active`, `search`. USER sees active rows only. |
| GET | `/api/v1/restaurants/{restaurant_id}` | USER, ADMIN | Restaurant and linked location details. |
| POST | `/api/v1/restaurants` | ADMIN | Create both location and restaurant transactionally. |
| PATCH | `/api/v1/restaurants/{restaurant_id}` | ADMIN | Update restaurant and linked location fields. |
| DELETE | `/api/v1/restaurants/{restaurant_id}` | ADMIN | Soft delete restaurant and linked location. |
| GET | `/api/v1/restaurants/{restaurant_id}/menu` | USER, ADMIN | Paginated; USER sees available products; ADMIN can pass `is_available` to filter. |
| POST | `/api/v1/restaurants/{restaurant_id}/menu` | ADMIN | Create a menu item. |
| PATCH | `/api/v1/menu-items/{item_id}` | ADMIN | Update item fields or availability. |
| DELETE | `/api/v1/menu-items/{item_id}` | ADMIN | Soft delete by setting `is_available=false`. |

Location create/update request fields: `name`, `description`, `category`, `latitude`, `longitude`, `icon`, `icon_color`, `is_active`, `metadata`. Restaurant create uses those location fields plus `restaurant_description`, `image_url`, `price_range`, `opening_hours`; category is always `RESTAURANT`. Restaurant responses include `id`, `location_id`, `name`, `description`, `category`, `latitude`, `longitude`, `icon`, `icon_color`, `is_active`, `restaurant_description`, `image_url`, `price_range`, `opening_hours`, `created_at`, `updated_at`. Menu item fields are `name`, `description`, `price`, and `is_available`; responses also include `id`, `restaurant_id`, `created_at`, `updated_at`.

### Marker category tables

Every marker has a shared row in `locations` for its map fields and a matching category row. The existing CRUD endpoints above create and update both rows in one transaction. Category changes move the association to the new category table; soft deletes preserve both rows. Restaurant markers use the existing `restaurants` table, which also holds restaurant-specific details. A restaurant created through `POST /locations` receives an empty restaurant detail row; `POST /restaurants` creates the marker and restaurant details together.

| Category | Category table |
|---|---|
| `STAGE` | `stages` |
| `RESTAURANT` | `restaurants` |
| `BAR` | `bars` |
| `TOILET` | `toilets` |
| `MEDICAL` | `medical_points` |
| `ENTRANCE` | `entrances` |
| `PARKING` | `parking_areas` |
| `INFO_POINT` | `info_points` |
| `OTHER` | `other_locations` |

The category tables use `location_id` as a primary key and foreign key to `locations.id`, plus UTC `created_at` and `updated_at`. Shared map fields remain in `locations`; these tables establish a one-to-one typed record and can hold type-specific fields when those are defined. No new category-specific HTTP paths are added: the established `/locations` and `/restaurants` CRUD paths are the single source for the Admin editor and map viewer.

List responses use the standard envelope with `data.items`, `data.total`, `data.page`, `data.limit`, and `data.total_pages`. Successful create returns HTTP 201; soft delete returns HTTP 204. Invalid input returns HTTP 422; missing or inaccessible records return HTTP 404; unauthorized and forbidden writes return HTTP 401 and 403.

### MySQL behavior and compatibility

The module uses InnoDB tables, UTF8MB4, UUIDs stored using the existing 16-byte binary strategy, foreign keys without cascading deletes, a unique constraint on `restaurants.location_id`, and indexes for active/category and relationship filters. MySQL JSON columns store `metadata` and `opening_hours`; the Python Location attribute is named `extra_data` because SQLAlchemy reserves `metadata`, while the API field remains `metadata`. MySQL `DATETIME` values are written as naive UTC wall time, consistent with the authentication tables. Pagination uses SQL `OFFSET/LIMIT`; operations that span multiple rows commit or roll back as a transaction. Deletes preserve data by marking records inactive/unavailable.

\# 3. PARTICIPANTS — `/participants`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/participants/me` | Get own profile | Participant |

| PATCH | `/participants/me` | Update own profile | Participant |

| DELETE | `/participants/me` | Delete account | Participant |

| GET | `/participants` | List participants | Admin |

| GET | `/participants/{participantId}` | Get participant | Admin |

| GET | `/participants/{participantId}/public-profile` | Public profile | Public |

| PATCH | `/participants/me/preferences` | Update preferences | Participant |

| GET | `/participants/me/activity` | Activity history | Participant |

| GET | `/participants/me/achievements` | Achievements | Participant |

| GET | `/participants/me/favorites` | Favorite items | Participant |

| PATCH | `/admin/participants/{participantId}/status` | Change account status | Admin |



\# 4. ARTISTS — `/artists`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/artists` | List artists | Public |

| GET | `/artists/{artistId}` | Artist details | Public |

| POST | `/admin/artists` | Create artist | Artist Manager |

| PATCH | `/admin/artists/{artistId}` | Update artist | Artist Manager |

| DELETE | `/admin/artists/{artistId}` | Archive artist | Admin |

| POST | `/artists/{artistId}/favorite` | Favorite artist | Participant |

| DELETE | `/artists/{artistId}/favorite` | Remove favorite | Participant |

| GET | `/participants/me/favorite-artists` | List favorite artists | Participant |



\# 5. FESTIVALS — `/festivals`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/festivals` | List festivals | Public |

| GET | `/festivals/{festivalId}` | Festival details | Public |

| POST | `/admin/festivals` | Create festival | Admin |

| PATCH | `/admin/festivals/{festivalId}` | Update festival | Admin |

| POST | `/admin/festivals/{festivalId}/publish` | Publish festival | Admin |

| POST | `/admin/festivals/{festivalId}/archive` | Archive festival | Admin |



\# 6. STAGES — `/stages`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/stages` | List stages | Public |

| GET | `/stages/{stageId}` | Stage details | Public |

| POST | `/admin/stages` | Create stage | Admin / Editor |

| PATCH | `/admin/stages/{stageId}` | Update stage | Admin / Editor |

| DELETE | `/admin/stages/{stageId}` | Archive stage | Admin |



\# 7. SCHEDULE — `/schedule`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/schedule` | Published schedule | Public |

| GET | `/schedule/days` | Festival days | Public |

| GET | `/schedule/stages` | Schedule stages | Public |

| GET | `/schedule/events/{eventId}` | Event details | Public |

| POST | `/admin/schedule/events` | Create event | Admin / Editor |

| PATCH | `/admin/schedule/events/{eventId}` | Update event | Admin / Editor |

| DELETE | `/admin/schedule/events/{eventId}` | Delete event | Admin |

| POST | `/admin/schedule/events/{eventId}/publish` | Publish event | Admin / Editor |

| POST | `/admin/schedule/events/{eventId}/unpublish` | Unpublish event | Admin / Editor |

| GET | `/participants/me/schedule` | Personal schedule | Participant |

| POST | `/participants/me/schedule/{eventId}` | Add event to schedule | Participant |

| DELETE | `/participants/me/schedule/{eventId}` | Remove event | Participant |



\# 8. MAPS — `/maps`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/maps` | Published maps | Public |

| GET | `/maps/{mapId}` | Map details | Public |

| GET | `/maps/{mapId}/layers` | Map layers | Public |

| GET | `/maps/{mapId}/points` | Map points | Public |

| POST | `/admin/maps` | Create map | Map Manager |

| PATCH | `/admin/maps/{mapId}` | Update map | Map Manager |

| DELETE | `/admin/maps/{mapId}` | Archive map | Admin |

| POST | `/admin/maps/{mapId}/layers` | Create layer | Map Manager |

| PATCH | `/admin/maps/layers/{layerId}` | Update layer | Map Manager |

| DELETE | `/admin/maps/layers/{layerId}` | Delete layer | Map Manager |

| POST | `/admin/maps/{mapId}/points` | Create point | Map Manager |

| PATCH | `/admin/maps/points/{pointId}` | Update point | Map Manager |

| DELETE | `/admin/maps/points/{pointId}` | Delete point | Map Manager |

| POST | `/admin/maps/{mapId}/publish` | Publish map | Admin / Map Manager |



Map geometry format: GeoJSON.



Supported map elements:



\- Main Stage

\- Secondary Stages

\- Bars

\- Food Court

\- Toilets

\- Water Stations

\- Medical Points

\- Security Points

\- Camping

\- Parking

\- Entrances

\- Exits

\- Custom Locations

\- Restricted Areas



\# 9. NOTIFICATIONS — `/notifications`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/notifications` | Public notifications | Public |

| GET | `/notifications/{notificationId}` | Notification details | Public |

| GET | `/notifications/me` | Personal notifications | Participant |

| PATCH | `/notifications/{notificationId}/read` | Mark as read | Participant |

| POST | `/admin/notifications` | Create notification | Admin / Editor |

| PATCH | `/admin/notifications/{notificationId}` | Update notification | Admin / Editor |

| POST | `/admin/notifications/{notificationId}/publish` | Publish notification | Admin / Editor |

| POST | `/admin/notifications/{notificationId}/schedule` | Schedule publication | Admin / Editor |

| DELETE | `/admin/notifications/{notificationId}` | Archive notification | Admin |



Notification types:



\- GENERAL

\- SCHEDULE\_CHANGE

\- ARTIST\_UPDATE

\- LOCATION\_CHANGE

\- IMPORTANT\_ALERT

\- PERSONAL

\- ENTERTAINMENT



\# 10. ENTERTAINMENT — `/entertainment`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/entertainment/feed` | Entertainment feed | Public |

| GET | `/entertainment/activities` | List activities | Public |

| GET | `/entertainment/activities/{activityId}` | Activity details | Public |

| POST | `/entertainment/activities/{activityId}/participate` | Join activity | Participant |

| GET | `/entertainment/leaderboard` | Leaderboard | Public |

| GET | `/entertainment/me` | Personal entertainment data | Participant |

| POST | `/entertainment/me/check-ins` | Submit check-in | Participant |

| GET | `/entertainment/me/achievements` | Personal achievements | Participant |

| POST | `/admin/entertainment/activities` | Create activity | Admin / Editor |

| PATCH | `/admin/entertainment/activities/{activityId}` | Update activity | Admin / Editor |

| POST | `/admin/entertainment/activities/{activityId}/publish` | Publish activity | Admin / Editor |

| DELETE | `/admin/entertainment/activities/{activityId}` | Archive activity | Admin |

| POST | `/admin/entertainment/achievements` | Create achievement | Admin |

| PATCH | `/admin/entertainment/achievements/{achievementId}` | Update achievement | Admin |

| GET | `/admin/entertainment/participation` | Participation statistics | Admin |



Entertainment features:



\- Quizzes

\- Polls

\- Challenges

\- Check-ins

\- Games

\- Achievements

\- Badges

\- Leaderboards

\- Interactive Experiences



\# 11. SOCIAL — `/social`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/social/feed` | Community feed | Public / Participant |

| POST | `/social/posts` | Create post | Participant |

| GET | `/social/posts/{postId}` | Post details | Public / Participant |

| DELETE | `/social/posts/{postId}` | Delete own post | Owner / Moderator |

| POST | `/social/posts/{postId}/like` | Like post | Participant |

| DELETE | `/social/posts/{postId}/like` | Unlike post | Participant |

| POST | `/social/users/{participantId}/follow` | Follow participant | Participant |

| DELETE | `/social/users/{participantId}/follow` | Unfollow participant | Participant |

| POST | `/social/reports` | Report content | Participant |

| GET | `/admin/social/reports` | Review reports | Moderator |

| PATCH | `/admin/social/reports/{reportId}` | Resolve report | Moderator |

| POST | `/admin/social/posts/{postId}/moderate` | Moderate post | Moderator |



\# 12. MEDIA — `/media`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| POST | `/media/uploads` | Create upload request | Authenticated |

| POST | `/media/uploads/{uploadId}/complete` | Complete upload | Upload Owner |

| GET | `/media/{mediaId}` | Media metadata | Public / Authorized |

| DELETE | `/media/{mediaId}` | Delete media | Owner / Admin |

| GET | `/admin/media` | Manage media | Admin / Editor |



\# 13. CMS — `/content`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/content/pages` | Published pages | Public |

| GET | `/content/pages/{slug}` | Page details | Public |

| GET | `/content/sections` | Website sections | Public |

| POST | `/admin/content/pages` | Create page | Admin / Editor |

| PATCH | `/admin/content/pages/{pageId}` | Update page | Admin / Editor |

| DELETE | `/admin/content/pages/{pageId}` | Archive page | Admin |

| POST | `/admin/content/pages/{pageId}/publish` | Publish page | Admin / Editor |

| POST | `/admin/content/pages/{pageId}/unpublish` | Unpublish page | Admin / Editor |

| POST | `/admin/content/sections` | Create section | Admin / Editor |

| PATCH | `/admin/content/sections/{sectionId}` | Update section | Admin / Editor |



\# 14. ADMINISTRATION — `/admin`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/admin/dashboard` | Dashboard overview | Admin |

| GET | `/admin/users` | Administrative users | Super Admin |

| POST | `/admin/users` | Create admin user | Super Admin |

| GET | `/admin/users/{userId}` | Admin user details | Super Admin |

| PATCH | `/admin/users/{userId}` | Update admin user | Super Admin |

| DELETE | `/admin/users/{userId}` | Disable admin user | Super Admin |

| GET | `/admin/roles` | List roles | Super Admin |

| POST | `/admin/roles` | Create role | Super Admin |

| PATCH | `/admin/roles/{roleId}` | Update role | Super Admin |

| GET | `/admin/permissions` | List permissions | Super Admin |

| GET | `/admin/audit-logs` | Audit history | Super Admin |



\# 15. ANALYTICS — `/analytics`



| Method | Endpoint | Description | Access |

|---|---|---|---|

| GET | `/admin/analytics/overview` | Dashboard statistics | Admin |

| GET | `/admin/analytics/participants` | Participant statistics | Admin |

| GET | `/admin/analytics/website` | Website analytics | Admin |

| GET | `/admin/analytics/entertainment` | Entertainment analytics | Admin |

| GET | `/admin/analytics/notifications` | Notification analytics | Admin |

| GET | `/admin/analytics/schedule` | Schedule analytics | Admin |

| GET | `/admin/analytics/maps` | Map analytics | Admin |



\# 16. REALTIME EVENTS — WEBSOCKET



| Event | Description |

|---|---|

| `schedule.updated` | Schedule changed |

| `map.updated` | Map changed |

| `artist.updated` | Artist information changed |

| `notification.published` | Notification published |

| `entertainment.activity.created` | Activity published |

| `participant.achievement.unlocked` | Achievement unlocked |



All WebSocket connections must authenticate and authorize access to private channels.



\# 17. STANDARD API RESPONSES



Success:



```json

{

&#x20; "success": true,

&#x20; "data": {},

&#x20; "meta": {

&#x20;   "timestamp": "2026-12-12T10:00:00Z",

&#x20;   "version": "1.0"

&#x20; }

}

```



Error:



```json

{

&#x20; "success": false,

&#x20; "error": {

&#x20;   "code": "VALIDATION\_ERROR",

&#x20;   "message": "Invalid request",

&#x20;   "details": \[]

&#x20; }

}

```



\# 18. HTTP STATUS CODES



| Status | Meaning |

|---|---|

| 200 | Success |

| 201 | Created |

| 204 | No Content |

| 400 | Bad Request |

| 401 | Unauthorized |

| 403 | Forbidden |

| 404 | Not Found |

| 409 | Conflict |

| 422 | Validation Error |

| 429 | Rate Limit |

| 500 | Internal Server Error |



\# 19. GLOBAL ENGINEERING RULES



1\. Every resource must use UUID identifiers.

2\. All timestamps must be stored in UTC.

3\. All write operations require server-side validation.

4\. Administrative endpoints require role-based authorization.

5\. Participants can only modify their own private information.

6\. Public endpoints return published content only.

7\. Content supports DRAFT, PUBLISHED and ARCHIVED states where applicable.

8\. Important administrative actions must be logged.

9\. API changes must update OpenAPI documentation.

10\. Breaking changes require a new API version.

11\. Pagination must use consistent `page` and `limit` parameters.

12\. Sensitive operations must support idempotency where appropriate.

13\. Personal data must comply with GDPR requirements.

14\. Frontend applications must never access the database directly.

15\. Secrets and credentials must never be exposed to frontend clients.



\---



## 20. DATABASE IMPLEMENTATION — MYSQL

The API contract uses MySQL 8.0+ with SQLAlchemy 2.0, the PyMySQL driver, and Alembic for schema migrations. Use InnoDB for all tables and `utf8mb4` for database, table, and connection character sets. Configure the SQLAlchemy URL with `mysql+pymysql` and `charset=utf8mb4`.

### MySQL-compatible data types and constraints

- **UUID identifiers:** MySQL has no native UUID column type. Store resource identifiers as `BINARY(16)` with application-level UUID conversion, or use `CHAR(36)` when readability is preferred. Referencing and referenced foreign-key columns must use matching types and signedness.
- **Relationships and foreign keys:** InnoDB supports foreign keys and transactions. Add indexes to foreign-key columns and frequently filtered columns. Use explicit `UNIQUE` constraints for values that must be unique; keep indexed string lengths within MySQL/InnoDB key limits.
- **JSON and GeoJSON:** MySQL 8.0 provides a native `JSON` type. Store map geometry as GeoJSON JSON documents when only the contract's GeoJSON representation is needed. Use the native `JSON` type rather than database-specific binary JSON or array column types.
- **Money:** Use `DECIMAL(p, s)` through SQLAlchemy `Numeric` and Python `Decimal`. Do not use floating-point types for prices.
- **Timestamps:** MySQL `DATETIME` does not retain a timezone. Normalize values to UTC before storage and serialize API timestamps with an explicit UTC offset (such as `Z`). Do not rely on a database-native timezone-aware column type.
- **Pagination:** Implement the existing `page` and `limit` parameters with bounded `LIMIT`/`OFFSET` queries and stable ordering. This does not change request or response fields.
- **Indexes:** Add indexes for common filters, sort keys, foreign keys, and uniqueness rules through Alembic migrations. Review generated MySQL index lengths and migration DDL before applying it.
- **Transactions:** Use SQLAlchemy 2.0 session transaction scopes for writes spanning multiple rows or tables. InnoDB provides transactional rollback; schema changes remain versioned in Alembic.

The endpoint inventory and JSON contract above are database-independent. No vendor-specific SQL expression or column type is required by the documented endpoints. The UUID storage mapping and UTC handling described here are implementation details and do not change API representations.

\# CONTRACT STATUS



This document defines the baseline endpoint inventory for Festival Platform API v1.0.



All modules must follow this contract.



Detailed request schemas, response schemas, validation rules and permission matrices will be defined in the complete OpenAPI specification during implementation.



\*\*No undocumented breaking API changes are permitted.\*\*

