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

#### Subtitle files

`GET /mux-video-uploader/mux-text-tracks/:id` exists only so Mux can download a subtitle file. The plugin gives Mux a URL with `expires` and `signature` (HMAC-SHA256, valid for 2 hours); any other request gets 404. The temporary `mux-text-track` row is deleted when Mux reports the track `ready` or `errored`, and rows older than 24 hours are removed at boot. Rows of generated captions (`track_id` and `asset_id` set) are kept. `server.url` must be the public URL of the server.

`sync()` in `server/src/utils/sync.ts` is fixed and tested but not called anywhere.

## 🪝 Webhooks

**Please note**: Since v3.4.2 every webhook is signature-verified over the raw request body. The host app must enable `includeUnparsed: true` on `strapi::body` (see "Webhook signature" above), otherwise every webhook is refused in `enforce` mode.

When setting up your Webhook configuration in the [Mux Dashboard](https://dashboard.mux.com/settings/webhooks), the "URL to notify" field should be in the format of—

```
{STRAPI_BASE_URL}/mux-video-uploader/webhook-handler
```

Where `{STRAPI_BASE_URL}` is the publicly accessible hostname of your [Strapi](https://strapi.io/) instance.

## 🧑‍⚖️ Permissions

Currently, anyone with "Super Admin" access to your [Strapi](https://strapi.io/) instance will be able to utilize the plugin for uploading and managing content within the [Strapi](https://strapi.io/) CE version. More sophisticated permissions can be defined for [Strapi](https://strapi.io/) Enterprise users using [RBAC](https://docs.strapi.io/developer-docs/latest/setup-deployment-guides/configurations/optional/rbac.html#declaring-new-conditions).

**Please note**: End Users can only have read operation permissions (`find`, `findOne` and `count`). Write operations are not supported due to potential security reasons.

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
