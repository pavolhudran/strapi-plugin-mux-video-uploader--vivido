/**
 * vivido2-api T-082 — the token type our routes speak (`video`, `thumbnail`, `storyboard`, `animated`) → the
 * signature type of the Mux SDK (`video`, `thumbnail`, `gif`, `storyboard`, `stats`, `drm_license`). `animated` is the
 * animated GIF / WebP preview (`image.mux.com/<id>/animated.gif`), signed with the `gif` audience; without the mapping
 * the SDK threw "Invalid signature type: animated" and the route answered 500. Anything else is no token type.
 */
const SIGNATURE_TYPES: Record<string, string> = {
  video: 'video',
  thumbnail: 'thumbnail',
  storyboard: 'storyboard',
  animated: 'gif',
};

export function muxSignatureType(type: unknown): string | null {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(SIGNATURE_TYPES, type)
    ? SIGNATURE_TYPES[type]
    : null;
}
