import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  contextPopulate,
  isPubliclyVisible,
  ownerPopulate,
  ownerUserIdOf,
  ownershipFilter,
  resolveCaller,
  resolvePublicContext,
  toOwnerAsset,
  toOwnerRow,
  toPublicAsset,
} from './asset-access';

const HOST_ATTRIBUTES = { lesson: {}, course: {}, playlist: {}, profile: {}, uploader_user_id: {} };
const PUBLIC_PROFILE = { documentId: 'p1', visibility: 'public', blocked: false, verified: true };
const PUBLIC_LESSON = {
  documentId: 'l1',
  visibility: 'public',
  blocked: false,
  verified: true,
  profile: PUBLIC_PROFILE,
};

describe('resolveCaller', () => {
  it('recognises the admin panel, a site admin, a user and an anonymous caller', () => {
    expect(resolveCaller({ state: { auth: { strategy: { name: 'admin' } } } } as any)).toEqual({ kind: 'admin' });
    expect(resolveCaller({ state: { user: { id: 1, role: { type: 'admin' } } } } as any)).toEqual({ kind: 'admin' });
    expect(resolveCaller({ state: { user: { id: 7, role: { type: 'creator' } } } } as any)).toEqual({
      kind: 'user',
      userId: 7,
    });
    expect(resolveCaller({ state: {} } as any)).toEqual({ kind: 'anonymous' });
  });
});

describe('ownerUserIdOf', () => {
  it('reads the owner through content, the profile, then the uploader stamp', () => {
    expect(ownerUserIdOf({ course: { profile: { user: { id: 7 } } }, uploader_user_id: 9 })).toBe(7);
    expect(ownerUserIdOf({ profile: { user: { id: 8 } } })).toBe(8);
    expect(ownerUserIdOf({ uploader_user_id: 9 })).toBe(9);
    expect(ownerUserIdOf({})).toBeNull();
  });
});

describe('ownershipFilter', () => {
  it('builds one clause per relation the host schema has', () => {
    expect(ownershipFilter(7, HOST_ATTRIBUTES)).toEqual({
      $or: [
        { lesson: { profile: { user: { id: { $eq: 7 } } } } },
        { course: { profile: { user: { id: { $eq: 7 } } } } },
        { playlist: { profile: { user: { id: { $eq: 7 } } } } },
        { profile: { user: { id: { $eq: 7 } } } },
        { uploader_user_id: { $eq: 7 } },
      ],
    });
  });

  it('returns null on the stock schema: nothing can be owned, so nothing is listed', () => {
    expect(ownershipFilter(7, { title: {} })).toBeNull();
  });
});

describe('populate helpers', () => {
  it('only name relations that exist', () => {
    expect(Object.keys(contextPopulate({ lesson: {}, profile: {} }))).toEqual(['lesson', 'profile']);
    expect(Object.keys(ownerPopulate({ course: {} }))).toEqual(['course']);
  });
});

describe('isPubliclyVisible', () => {
  it('needs public, not blocked, not deleted content with a public, not blocked profile', () => {
    expect(isPubliclyVisible(PUBLIC_LESSON, 'content', true)).toBe(true);
    expect(isPubliclyVisible({ ...PUBLIC_LESSON, visibility: 'private' }, 'content', true)).toBe(false);
    expect(isPubliclyVisible({ ...PUBLIC_LESSON, blocked: true }, 'content', true)).toBe(false);
    expect(isPubliclyVisible({ ...PUBLIC_LESSON, deleted_at: '2026-01-01' }, 'content', true)).toBe(false);
    expect(
      isPubliclyVisible({ ...PUBLIC_LESSON, profile: { ...PUBLIC_PROFILE, blocked: true } }, 'content', true)
    ).toBe(false);
    expect(isPubliclyVisible({ ...PUBLIC_LESSON, profile: null }, 'content', true)).toBe(false);
    // Host rule is blocked $eq false: a row without a value is not public (vivido2-api visibilityFilters)
    expect(isPubliclyVisible({ ...PUBLIC_LESSON, blocked: null }, 'content', true)).toBe(false);
    expect(
      isPubliclyVisible({ ...PUBLIC_LESSON, profile: { ...PUBLIC_PROFILE, blocked: null } }, 'content', true)
    ).toBe(false);
    expect(isPubliclyVisible({ ...PUBLIC_PROFILE, blocked: undefined }, 'profile', false)).toBe(false);
    expect(isPubliclyVisible(null, 'content', true)).toBe(false);
  });

  it('applies the verified rule only when required', () => {
    const unverified = { ...PUBLIC_LESSON, verified: false };
    expect(isPubliclyVisible(unverified, 'content', true)).toBe(false);
    expect(isPubliclyVisible(unverified, 'content', false)).toBe(true);
    expect(isPubliclyVisible({ ...PUBLIC_PROFILE, verified: false }, 'profile', true)).toBe(false);
    expect(isPubliclyVisible(PUBLIC_PROFILE, 'profile', true)).toBe(true);
  });
});

describe('projections', () => {
  const row = {
    id: 3,
    documentId: 'a1',
    title: 'T',
    playback_id: 'pb',
    signed: false,
    isReady: true,
    duration: 10,
    aspect_ratio: '16:9',
    chapters: [],
    asset_id: 'mux-1',
    upload_id: 'up-1',
    asset_data: { passthrough: 'x' },
    error_message: null,
    compliance_flags: ['compliant'],
    uploader_user_id: 7,
    createdBy: { id: 1 },
    lesson: { documentId: 'l1', profile: { user: { id: 7 } } },
  };

  it('public projection has only safe fields plus the visible context', () => {
    expect(toPublicAsset(row, { lesson: { documentId: 'l1' } })).toEqual({
      id: 3,
      documentId: 'a1',
      title: 'T',
      playback_id: 'pb',
      signed: false,
      isReady: true,
      duration: 10,
      aspect_ratio: '16:9',
      chapters: [],
      lesson: { documentId: 'l1' },
    });
  });

  it('owner projections never contain the uploader stamp or audit relations', () => {
    expect(toOwnerAsset(row)).not.toHaveProperty('uploader_user_id');
    expect(toOwnerAsset(row)).not.toHaveProperty('createdBy');
    expect(toOwnerAsset(row)).toHaveProperty('asset_data');
    expect(toOwnerAsset(row)).toHaveProperty('lesson');

    expect(toOwnerRow(row)).not.toHaveProperty('lesson');
    expect(toOwnerRow(row)).not.toHaveProperty('uploader_user_id');
    expect(toOwnerRow(row)).toHaveProperty('asset_id', 'mux-1');
  });
});

describe('resolvePublicContext', () => {
  let finders: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    finders = {
      'api::lesson.lesson': vi.fn().mockResolvedValue(null),
      'api::course.course': vi.fn().mockResolvedValue(null),
      'api::playlist.playlist': vi.fn().mockResolvedValue(null),
      'api::profile.profile': vi.fn().mockResolvedValue(null),
    };
    vi.stubGlobal('strapi', {
      documents: (uid: string) => ({ findFirst: finders[uid] }),
      log: { warn: vi.fn() },
    });
  });

  it('asks for the published version, from the content side', async () => {
    await resolvePublicContext('a1', HOST_ATTRIBUTES, true);

    expect(finders['api::lesson.lesson']).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'published', filters: { mux_asset: { documentId: { $eq: 'a1' } } } })
    );
  });

  it('returns only the visible relations, reduced to security fields', async () => {
    finders['api::lesson.lesson'].mockResolvedValue({ ...PUBLIC_LESSON, title: 'secret title', deleted_at: null });
    finders['api::course.course'].mockResolvedValue({ ...PUBLIC_LESSON, documentId: 'c1', visibility: 'private' });

    expect(await resolvePublicContext('a1', HOST_ATTRIBUTES, true)).toEqual({
      lesson: { documentId: 'l1', visibility: 'public', blocked: false, verified: true, profile: PUBLIC_PROFILE },
    });
  });

  it('fails closed when a lookup throws', async () => {
    finders['api::lesson.lesson'].mockRejectedValue(new Error('unknown attribute'));
    expect(await resolvePublicContext('a1', HOST_ATTRIBUTES, true)).toEqual({});
  });
});
