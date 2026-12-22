# Mux Video Uploader

A [Strapi](https://strapi.io/) plugin for managing uploads to [Mux](https://mux.com).

This plugin provides the ability to upload content via a url or a direct file upload to [Mux](https://mux.com).

## 🤩 Features

- Upload videos using a url or a file to [Mux](https://mux.com) from inside of [Strapi](https://strapi.io/)
- Manage assets with the plugin's asset grid and pagination capabilities
- Search for assets using title or [Mux](https://mux.com) Asset ID values
- Preview content using a player (powered by the [mux-player-react](https://github.com/muxinc/elements/tree/main/packages/mux-player-react) project)
- Delete assets which result in the [Mux](https://mux.com) Asset also being deleted
- Support uploading audio files
- Attachment of either sidecar subtitle files (supports `.vtt` or `.srt` files) or Mux's auto-generated captions
- Enable Signed playback for protected video delivery
- Support of Mux's video quality and maximum stream resolution
- Enable MP4 downloads on assets during upload
- [Mux](https://mux.com) updates [Strapi](https://strapi.io/) automatically when the asset is ready using Webhooks

## 🧑‍💻 Install

For installing with **Strapi v5**, install the latest—

```bash
npm i strapi-plugin-mux-video-uploader@latest

yarn add strapi-plugin-mux-video-uploader@latest
```

For installing with **Strapi v4**, install v2.0.0—

```bash
npm i strapi-plugin-mux-video-uploader@2.8.4

yarn add strapi-plugin-mux-video-uploader@2.8.4
```

## 🖐 Requirements

- A [Mux](https://mux.com) account
- You will need both the **Access Token** and **Secret Key** scoped with "Full Access" permissions which can be created in the [Mux Dashboard](https://dashboard.mux.com/settings/access-tokens)
- (Optional) If you plan to support [Signed video playback](https://docs.mux.com/guides/secure-video-playback), you will need to obtain a Signing key set
- The **Webhook Signing Secret** which can be created in the [Mux Dashboard](https://dashboard.mux.com/settings/webhooks) (See the [Webhooks](#Webhooks) section for more info)
- Tested with [Strapi](https://strapi.io/) v5.0.6 Community Edition

## ⚙️ Configuration

In order for this plugin to communicate with [Mux](https://mux.com), some configuration values need to be set for the plugin before it can be used.

**Starting in v3.0.0 of this plugin, we have switch to Strapi's File Based Config**.  To increase the portability of clustered deployments, we have switched to this paradigm to manage app configs.  This means that setting the configurations using the Settings view in the [Strapi](https://strapi.io/) Admin UI will no longer be available.

In migrating to v3.0.0, you will need to transition to the [Strapi](https://strapi.io/) File Based Config and copy the values that you had used to initially set up your plugin—

### Typescript - Plugin Config

```ts
// Path: ./config/plugins.ts
export default ({env}) => ({
  // ...
  "mux-video-uploader": {
    enabled: true,
    config: {
      accessTokenId: env('ACCESS_TOKEN_ID'),
      secretKey: env('ACCESS_TOKEN_SECRET'),
      webhookSigningSecret: env('WEBHOOK_SIGNING_SECRET'),
      playbackSigningId: env('SIGNING_KEY_ID'),
      playbackSigningSecret: env('SIGNING_KEY_PRIVATE_KEY'),
    }
  }
  // ...
});
```

### Javascript - Plugin Config

```js
// Path: ./config/plugins.js
module.exports = ({env}) => ({
  // ...
  "mux-video-uploader": {
    enabled: true,
    config: {
      accessTokenId: env('ACCESS_TOKEN_ID'),
      secretKey: env('ACCESS_TOKEN_SECRET'),
      webhookSigningSecret: env('WEBHOOK_SIGNING_SECRET'),
      playbackSigningId: env('SIGNING_KEY_ID'),
      playbackSigningSecret: env('SIGNING_KEY_PRIVATE_KEY'),
    }
  }
  // ...
});
```

### Webhook signature

- `webhookSigningSecret` — Mux webhook signing secret. Several secrets may be given as a comma-separated list (one per Mux environment). Every webhook is verified: HMAC-SHA256 over `<t>.<raw body>`, 5 minute tolerance.
- `webhookSignatureMode` — `enforce` (default) refuses unverified webhooks (401 without the header, 403 otherwise). `warn` logs the failure and still processes the event; use it only for the first deploy.

The host app must enable the unparsed body: `{ name: 'strapi::body', config: { includeUnparsed: true } }` in `config/middlewares`.

### Uploads, reads and subtitles (since 3.5.0)

- `uploadCorsOrigins` — origins allowed to upload directly to Mux (comma-separated string or array). The upload is created with the request's origin when it is on the list or is the server's own admin panel (same host), otherwise with the first listed origin. With an empty list only admin-panel uploads work; everything else is refused. A wildcard is never sent to Mux.
- `publicReadsRequireVerified` — default `true`. Anonymous asset lookups require the attached content to be `verified`.
- `textTrackSigningSecret` — optional. Secret for the signed subtitle URLs given to Mux. When empty, the key is derived from `secretKey`.

#### Who can read `mux-asset` over the content API

| Caller | `GET /mux-asset` | `GET /mux-asset/count`, `/:documentId`, `/upload/:id`, `/asset/:id` | `GET /mux-asset/playback/:id` |
|---|---|---|---|
| anonymous | only `filters[playback_id][$eq]=<id>`, only assets attached to published, public content; safe fields | 401 | public content only, safe fields |
| logged-in user | own assets (through lesson/course/playlist/profile or `uploader_user_id`), plus the anonymous lookup | own assets, else 404 | own asset, else as anonymous |
| role type `admin`, admin panel | everything | everything | everything |

Caller filters are validated with `strapi.contentAPI.validate.query`; `populate` and `fields` from the caller are ignored; page size is capped at 1000. Keep `mux-asset.find` granted to the public role if other content types populate their `mux_asset` relation for anonymous visitors.

The image proxies (`/thumbnail`, `/storyboard`, `/animated`) validate the playback id, the format and every forwarded parameter (400 otherwise) and answer 404/403/502 for upstream failures.

#### Writes

`POST /mux-asset`: from a caller who is not an admin only `title` and `upload_id` are read from the body (plain or wrapped in `data`); the caller is stored as `uploader_user_id` when the host schema has that attribute, and the answer is the owner view of the new row. `upload_id` is taken only in the Mux id shape (else 400) and only when no other row has it (else 409 `mux-asset.uploadIdTaken`), so a host app that creates its own Mux direct upload can register it and find it again through `/mux-asset/upload/:id` and the `video.upload.asset_created` webhook. Admins can still send any attribute.

Titles: the schema requires 3 to 255 characters and `mux-asset` has no drafts, so the title is checked on every create. A missing, blank or shorter title is stored as `Untitled upload` — in `POST /mux-asset` (non-admin) and in `POST /direct-upload` / `POST /remote-upload`; a sent title must be a string of at most 255 characters (else 400). Rename the asset once the user has given a title.

`PUT /mux-asset/:documentId`: a caller who is not an admin must be the uploader of the row (`uploader_user_id`); otherwise 404. Rows without a stamp can be updated by admins only — a host app that adds the attribute later should stamp its existing rows.

#### Upload errors (since 3.5.1)

`POST /direct-upload` and `POST /remote-upload` never pass on the text or status of an unexpected error:

- body validation → 400 `ValidationError` with field paths and codes only (unchanged);
- the Mux call fails (any answer, also 401 / 403, or no answer) → 502 `{ "data": null, "error": { "status": 502, "name": "BadGatewayError", "message": "Video upload service unavailable", "details": { "code": "mux_upload_failed" } } }` — a Mux 401 never reaches the caller as 401, where it would look like an expired session. The server log names the handler, the error class and the upstream status, never the Mux answer;
- anything else (storing the asset, text tracks …) → the fixed 500 `Internal Server Error` body, logged on the server.

#### Subtitle files

`GET /mux-video-uploader/mux-text-tracks/:id` exists only so Mux can download a subtitle file. The plugin gives Mux a URL with `expires` and `signature` (HMAC-SHA256, valid for 2 hours); any other request gets 404. The temporary `mux-text-track` row is deleted when Mux reports the track `ready` or `errored`, and rows older than 24 hours are removed at boot. Rows of generated captions (`track_id` and `asset_id` set) are kept. `server.url` must be the public URL of the server.

`sync()` in `server/src/utils/sync.ts` is fixed and tested but not called anywhere.

### Several accounts (since 3.6.0)

One install can work with several Mux accounts (environments). Without the settings below the plugin behaves exactly like 3.5.1: one account, `DEFAULT`, configured by the top-level fields.

```ts
// Path: ./config/plugins.ts
"mux-video-uploader": {
  enabled: true,
  config: {
    // DEFAULT — the top-level fields, unchanged
    accessTokenId: env('MUX_ACCESS_TOKEN_ID'),
    secretKey: env('MUX_ACCESS_TOKEN_SECRET'),
    playbackSigningId: env('MUX_SIGNING_KEY_ID'),
    playbackSigningSecret: env('MUX_SIGNING_KEY_PRIVATE_KEY'),
    webhookSigningSecret: env('MUX_WEBHOOK_SIGNING_SECRET'),
    // Further accounts by key: /^[A-Z][A-Z0-9_]{0,31}$/ (DEFAULT itself is not allowed here)
    accounts: {
      ERGOBODY: {
        accessTokenId: env('MUX_ACCESS_ERGOBODY_TOKEN_ID'),      // required
        secretKey: env('MUX_ACCESS_ERGOBODY_TOKEN_SECRET'),      // required
        playbackSigningId: env('MUX_ERGOBODY_SIGNING_KEY_ID'),
        playbackSigningSecret: env('MUX_ERGOBODY_SIGNING_KEY_PRIVATE_KEY'),
        webhookSigningSecret: env('MUX_ERGOBODY_WEBHOOK_SIGNING_SECRET'), // one secret or a comma list
      },
    },
    // Optional: async (key) => credentials | null, asked BEFORE `accounts` for every key except DEFAULT.
    // null / undefined → the static map. Meant for accounts kept elsewhere (keys `creator:<id>`, /^creator:[a-z0-9]{1,64}$/).
    resolveAccount: undefined,
  },
},
```

- **Validation at boot:** every `accounts` entry needs `accessTokenId` and `secretKey`, keys must match the pattern, `resolveAccount` must be a function. Error messages name the key and the missing field, never a value.
- **Which account an asset belongs to:** the row's `mux_account`, else `DEFAULT`. The plugin's own `mux-asset` schema has no such attribute: the host adds a `mux_account` string attribute to its extended `mux-asset` schema. Without the attribute nothing is written and every row is `DEFAULT`.
- **Every Mux call takes the asset's account:** reading an asset, deleting it, text tracks (create / delete), signing playback tokens (the account's own signing key — a token of one Mux environment is not valid in another), the static-rendition and track webhooks, `sync()`.
- **New uploads:** `POST /direct-upload` and `POST /remote-upload` create the upload in `ctx.state.muxAccount`, which the host sets in a wrapper before the handler (e.g. from the uploader's profile); nothing set (admin panel, older hosts) → `DEFAULT`. The new row stores the key in `mux_account` for a non-DEFAULT account when the host schema has the attribute; `DEFAULT` rows stay without a key, like 3.5.1 rows. An account configured nowhere (or an invalid key) answers 503 `{ "data": null, "error": { "status": 503, "name": "ServiceUnavailableError", "message": "Video upload service unavailable", "details": { "code": "mux_account_not_configured" } } }` before anything is stored or sent to Mux.
- **Signing:** `GET /sign/:playbackId` signs with the account of the asset row it found (the entitlement gate is unchanged); an account configured nowhere → 503 `mux_account_not_configured`, nothing is signed with another key. `service('mux').signPlaybackId(playbackId, type, account?)` — without `account` it signs with `DEFAULT`, so host code that signs by itself must pass `accountOfAsset(row)`.
- **Service signatures:** `getAssetById(id, account?)`, `getAssetByUploadId(id, account?)`, `deleteAsset(id, account?)`, `createAssetTextTracks(id, tracks, account?)`, `deleteAssetTextTracks(id, trackIds, account?)`, `getDirectUploadUrl({ …, account? })`, `createRemoteAsset({ …, account? })`, `signPlaybackId(playbackId, type, account?)`; no account = `DEFAULT`. Clients are cached per key and rebuilt when the credentials change.
- **Marker for host apps:** `accountsScoped: true` on the `mux` service (factory and instance). A host that stores non-DEFAULT accounts should refuse them (fail closed) when the installed plugin lacks the marker.
- Subtitle URLs for Mux stay signed with the plugin's own key (`textTrackSigningSecret` / derived from the DEFAULT `secretKey`); they are verified by this server only, whatever the account.

#### Webhooks per account

| Path | Verified with | Rows it may change |
|---|---|---|
| `POST /mux-video-uploader/webhook-handler` (legacy) | every statically known secret: `accounts.*.webhookSigningSecret` first, then the top-level `webhookSigningSecret` list | rows of the account whose secret matched (a secret listed in both places belongs to the account; top-level-only secrets = `DEFAULT`) |
| `POST /mux-video-uploader/webhook-handler/DEFAULT` | the top-level list without secrets that belong to another account | `DEFAULT` rows (`mux_account` null or `DEFAULT`) |
| `POST /mux-video-uploader/webhook-handler/<KEY>` | only that account's `webhookSigningSecret` (static map or `resolveAccount`) | rows with `mux_account = <KEY>` |

- An unknown or invalid key → 404 `{ "error": "unknown_mux_account" }` (the key is not echoed); an account without a webhook secret → 403 like a missing secret (logged as a configuration error).
- Rows are looked up in the verified account only: an event can never update a row of another account. On a host without the `mux_account` attribute every row is `DEFAULT`, so events of another account update nothing.
- `video.live_stream.*` events are ignored (answered `ignored`), as before.
- `verifyMuxWebhookSignature` returns `{ valid: true, matchedIndex }` (index of the secret that matched).
- The handler carries the marker `accountsScoped: true` next to `signatureVerified`.
- Point each Mux environment at its own path (`…/webhook-handler/<KEY>`). The legacy path keeps working for hosts that have not switched yet.

#### Release notes 3.6.1

- Fixed: `GET /sign/:playbackId?type=animated` signs with the Mux SDK type `gif` (the animated preview `image.mux.com/<id>/animated.gif`); it answered 500 "Invalid signature type: animated" before. The `mux` service's `signPlaybackId` refuses any other type than `video`, `thumbnail`, `storyboard`, `animated` with a validation error (400) before any Mux call (vivido2-api T-082).
- Compatible: routes, markers and the entitlement gate are unchanged.

#### Release notes 3.6.0

- New: several Mux accounts — `accounts` map, optional async `resolveAccount(key)` hook, per-asset `mux_account` used by every Mux call (client, signing key, upload, delete, text tracks, webhooks, sync); uploads take `ctx.state.muxAccount` set by the host.
- New: per-account webhook path `/mux-video-uploader/webhook-handler/:account`; the legacy path tells which secret matched and applies the same row rule.
- New: marker `accountsScoped` on the `mux` service and on `muxWebhookHandler`; error code `mux_account_not_configured` (503) for uploads and signing in an account configured nowhere.
- Changed: `verifyMuxWebhookSignature` returns `matchedIndex` when valid; Mux clients are cached per account (rebuilt when credentials change); service methods take an optional trailing `account` argument.
- Compatible: without `accounts` / `resolveAccount` and without the `mux_account` attribute the plugin behaves like 3.5.1 (`server/src/compat-v3.5.1.test.ts`). The markers `signatureVerified`, `entitlementGated` and `find.readScoped`, the upload error mapping, the signed subtitle URLs and the `@strapi/utils` peer dependency are unchanged.

## 🪝 Webhooks

**Please note**: Since v3.4.2 every webhook is signature-verified over the raw request body. The host app must enable `includeUnparsed: true` on `strapi::body` (see "Webhook signature" above), otherwise every webhook is refused in `enforce` mode.

When setting up your Webhook configuration in the [Mux Dashboard](https://dashboard.mux.com/settings/webhooks), the "URL to notify" field should be in the format of—

```
{STRAPI_BASE_URL}/mux-video-uploader/webhook-handler
```

Where `{STRAPI_BASE_URL}` is the publicly accessible hostname of your [Strapi](https://strapi.io/) instance.

With several Mux accounts (since 3.6.0) give each Mux environment its own URL, `{STRAPI_BASE_URL}/mux-video-uploader/webhook-handler/<ACCOUNT KEY>` (e.g. `/DEFAULT`, `/ERGOBODY`), and put that environment's signing secret into the account's `webhookSigningSecret`. See "Webhooks per account" above.

## 🧑‍⚖️ Permissions

**Admin panel.** Anyone with "Super Admin" access to your [Strapi](https://strapi.io/) instance can use the plugin for uploading and managing content in the [Strapi](https://strapi.io/) CE version. More detailed permissions can be defined for [Strapi](https://strapi.io/) Enterprise users using [RBAC](https://docs.strapi.io/developer-docs/latest/setup-deployment-guides/configurations/optional/rbac.html#declaring-new-conditions).

**Content API (end users).** The routes below are granted per users-permissions role (Settings → Users & Permissions → Roles → Mux-video-uploader). A granted route still applies the checks in the handler (since 3.5.0), so granting an action never exposes other users' assets:

| Action | Route | Check in the handler (since 3.5.0) |
|---|---|---|
| `mux-asset.find` | `GET /mux-asset` | anonymous: only `filters[playback_id][$eq]=<id>` of an asset on published, public, not deleted content (also `verified` while `publicReadsRequireVerified` is on, the default), safe fields; no list (401 without that filter); logged-in user: own assets, or the same exact playback lookup when none of them matches; role type `admin`: everything. Keep it granted to the public role if other content types populate their `mux_asset` relation for anonymous visitors. |
| `mux-asset.count` | `GET /mux-asset/count` | 401 anonymous; counts own assets only |
| `mux-asset.findOne`, `mux-asset.getByUploadId`, `mux-asset.getByAssetId` | `GET /mux-asset/:documentId`, `/mux-asset/upload/:uploadId`, `/mux-asset/asset/:assetId` | 400 for a malformed id; 401 anonymous; own assets only, else 404 |
| `mux-asset.getByPlaybackId` | `GET /mux-asset/playback/:playbackId` | own asset, else public content only with safe fields, else 404 |
| `mux-asset.create` | `POST /mux-asset` | 401 anonymous; non-admin: only `title` and `upload_id` are read (`upload_id` in the Mux id shape and not used by another row, else 400 / 409 `mux-asset.uploadIdTaken`; a title that is not a text or longer than 255 characters → 400; a missing, blank or too short title is stored as `Untitled upload`); the caller is stored as `uploader_user_id` |
| `mux-asset.update` | `PUT /mux-asset/:documentId` | 401 anonymous; non-admin: only the uploader (`uploader_user_id`), else 404 |
| `mux.postDirectUpload`, `mux.postRemoteUpload` | `POST /direct-upload`, `POST /remote-upload` | body validated (400 with field path and code; a remote upload needs `url`); direct uploads get a `cors_origin` from `uploadCorsOrigins`, never `*` (500 `upload_cors_not_configured` when the list is empty and the request is not from the admin panel); a missing or too short title is stored as `Untitled upload`; a failing Mux call answers 502 `mux_upload_failed`, any other unexpected error a fixed 500, neither with the original text (since 3.5.1; see "Upload errors"). The plugin checks no owner or profile here and does not record the uploader — grant them only to roles that may upload, or gate them in the host app |
| `mux.deleteMuxAsset` | `DELETE /mux-asset/:documentId` | no owner check in the plugin — grant it to administrators only, or add an owner check in the host app |
| `mux.thumbnail`, `mux.storyboard`, `mux.animated` | `GET /thumbnail/:documentId`, `/storyboard/:documentId`, `/animated/:documentId` | input validated (400); upstream errors mapped to 404 / 403 / 502 |
| `mux.signMuxPlaybackId` | `GET /sign/:playbackId?type=` | only stored assets (else 404); `thumbnail` / `animated` are signed for anyone; `video` / `storyboard` of a lesson / course: free live content for anyone, paid live content for the owner, role type `admin` and entitled callers through the host service `api::entitlement.entitlement.checkPaidSingle` (refused when the host has none), drafts and deleted content for the owner and role type `admin` only; the admin panel bypasses |
| `mux.textTrack` | `GET /mux-text-tracks/:documentId` | only with the signed, expiring URL the plugin gives to Mux; anything else 404. Mux itself downloads through the open `/mux-video-uploader/mux-text-tracks/:documentId` route, so no role needs this grant |
| `mux-settings.isConfigured` | `GET /mux-settings` | reports only whether the plugin is configured |

Role type `admin` (users-permissions) is treated like the admin panel: no scoping. Ownership comes from the host's relations (`lesson` / `course` / `playlist` / `profile` → `profile.user`) and from `uploader_user_id` (integer attribute the host adds to the `mux-asset` schema). On a stock schema without them, logged-in users list nothing and only admins can update.

**Please note**: an asset uploaded by one user and attached to another user's content can be updated by the uploader and admins only, not by the content owner.

## 🤝 Contributing

Contributions, issues and feature requests are welcome!

Developers for this plugin should take a look at the `README_INTERNAL.md` document for details on setting up dev environments.

If you encounter an error or have questions, please feel free to file inquiries on the [Issues](https://github.com/muxinc/strapi-plugin-mux-video-uploader/issues) page for `strapi-plugin-mux-video-uploader`.

## 🗣 FAQ

### My Strapi instance is not publicly available, can I still use Webhooks?

Yes! However, in order to make it work, you'll need a "Webhook Relay" that runs from within your network. You can use a Webhook Relay service like Smee (https://smee.io/) or ngrok (https://ngrok.com/) to forward Webhook events to an instance of [Strapi](https://strapi.io/) behind a firewall.

### I've installed the plugin, but the Strapi Admin UI doesn't show it

This happens when you need to rebuild your [Strapi](https://strapi.io/) instance. To do this, you need delete the `.cache`, `.strapi`, and `build` folders (while [Strapi](https://strapi.io/) is off) and restart to rebuild the instance.

Here is an example of how to do this on a unix-based operating system from within the [Strapi](https://strapi.io/) application root—

```bash
rm -rf ./.cache ./build ./.strapi
```

### Custom subtitles and captions aren't working

When uploading a video with custom text tracks, Mux asks for an URL pointing to these files. This feature currently works only on deployed [Strapi](https://strapi.io/) installations.

When developing locally with [Strapi](https://strapi.io/), we don't have a globally reachable URL. Unlike webhooks with which we can use a local webhook proxy (e.g. Smee.io or ngrok), the plugin currently offers no way to configure a base URL to receive Mux's caption download requests. You'll still be able to upload videos, but the tracks won't be properly parsed by Mux.

Another approach would be to use tunnel service such as Cloudflare ZeroTrust or Tailscale to route requests against a publicly accessible hostname to your local instance.  If you go this route, you will need to ensure that you configure [Strapi](https://strapi.io/) to use the hostname when generating the Mux's caption download requests.  Here is an example of how to do that—

### Typescript - Server Config

```ts
// Path: ./config/server.ts
export default ({ env }) => ({
  // ... Existing properties set by Strapi
  url: env('PUBLIC_URL', 'https://your_host.domain.tld'),
});
```

### Javascript - Server Config

```js
// Path: ./config/server.js
module.exports = ({ env }) => ({
  // ... Existing properties set by Strapi
  url: env('PUBLIC_URL', 'https://your_host.domain.tld'),
});
```

## ❤️ Thanks

[Strapi.io](https://strapi.io/)

## 📚 References

- [Mux - Webhooks](https://docs.mux.com/docs/webhooks)
- [Mux - Authentication](https://docs.mux.com/docs/authentication)
- [Strapi.io](https://strapi.io/)
