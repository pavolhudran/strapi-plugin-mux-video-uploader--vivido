const normaliseOrigin = (value: string): string | null => {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    // "*", "null" and other non-URLs end here
    return null;
  }
};

// Config value: comma-separated string or string[]
export const parseOriginList = (value: unknown): string[] => {
  const raw: unknown[] = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  const origins: string[] = [];

  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const origin = normaliseOrigin(entry);
    if (origin && !origins.includes(origin)) origins.push(origin);
  }

  return origins;
};

// The browser that uploads must match cors_origin. The caller's origin is used only when it is
// allowlisted or is this server's own UI (the admin panel: Origin host = the Host that was called).
// Anything else gets the primary app origin, so an upload URL requested from a foreign page is
// useless there. null = nothing to fall back to; the caller must refuse (never "*").
export const resolveUploadCorsOrigin = (
  requestOrigin: unknown,
  allowed: string[],
  requestHost?: string
): string | null => {
  const origin = typeof requestOrigin === 'string' ? normaliseOrigin(requestOrigin) : null;

  if (origin && allowed.includes(origin)) return origin;
  if (origin && requestHost && new URL(origin).host === requestHost.toLowerCase()) return origin;

  return allowed[0] ?? null;
};
