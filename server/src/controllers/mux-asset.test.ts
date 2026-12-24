import { errors } from '@strapi/utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getConfig: vi.fn(), queryAsset: vi.fn() }));

vi.mock('../utils', () => ({ Config: { getConfig: mocks.getConfig }, getService: vi.fn() }));
vi.mock('../utils/resolve-mux-asset', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/resolve-mux-asset')>()),
  queryAsset: mocks.queryAsset,
  resolveMuxAsset: vi.fn(),
}));
vi.mock('../utils/text-tracks', () => ({ updateTextTracks: vi.fn() }));

import { updateTextTracks } from '../utils/text-tracks';
import controller from './mux-asset';

const ASSET = 'plugin::mux-video-uploader.mux-asset';

const ROW = {
  id: 3,
  documentId: 'a1',
  title: 'T',
  playback_id: 'pb1',
  signed: false,
  isReady: true,
  duration: 10,
  aspect_ratio: '16:9',
  chapters: [],
  asset_id: 'mux-1',
  upload_id: 'up-1',
  asset_data: { passthrough: 'x' },
  uploader_user_id: 7,
};

const PUBLIC_PROFILE = { documentId: 'p1', visibility: 'public', blocked: false, verified: true };
const PUBLIC_LESSON = {
  documentId: 'l1',
  visibility: 'public',
  blocked: false,
  verified: true,
  profile: PUBLIC_PROFILE,
};

const USER = { user: { id: 7, role: { type: 'creator' } }, auth: { strategy: { name: 'users-permissions' } } };
const OTHER = { user: { id: 8, role: { type: 'consumer' } }, auth: { strategy: { name: 'users-permissions' } } };
const SITE_ADMIN = { user: { id: 1, role: { type: 'admin' } } };
const ADMIN_PANEL = { auth: { strategy: { name: 'admin' } } };

const makeCtx = (state: any = {}, query: any = {}, params: any = {}) =>
  ({
    state,
    query,
    params,
    status: 200,
    body: undefined as unknown,
    unauthorized: vi.fn(),
    notFound: vi.fn(),
    badRequest: vi.fn(),
  }) as any;

describe('mux-asset reads (#52)', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let count: ReturnType<typeof vi.fn>;
  let dbFindOne: ReturnType<typeof vi.fn>;
  let lessonFindFirst: ReturnType<typeof vi.fn>;
  let validateQuery: ReturnType<typeof vi.fn>;
  let sanitizeQuery: ReturnType<typeof vi.fn>;
  let log: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    vi.clearAllMocks();
    findMany = vi.fn().mockResolvedValue([]);
    count = vi.fn().mockResolvedValue(0);
    dbFindOne = vi.fn().mockResolvedValue(null);
    lessonFindFirst = vi.fn().mockResolvedValue(null);
    validateQuery = vi.fn().mockResolvedValue(undefined);
    sanitizeQuery = vi.fn(async (query: unknown) => query);
    log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
    mocks.getConfig.mockResolvedValue({ publicReadsRequireVerified: true });

    vi.stubGlobal('strapi', {
      contentType: () => ({ attributes: { lesson: {}, course: {}, playlist: {}, profile: {}, uploader_user_id: {} } }),
      documents: (uid: string) => {
        if (uid === ASSET) return { findMany, count };
        if (uid === 'api::lesson.lesson') return { findFirst: lessonFindFirst };
        return { findFirst: vi.fn().mockResolvedValue(null) };
      },
      db: { query: () => ({ findOne: dbFindOne }) },
      contentAPI: { validate: { query: validateQuery }, sanitize: { query: sanitizeQuery } },
      log,
    });
  });

  it('marks find as readScoped for the host app', () => {
    expect((controller.find as any).readScoped).toBe(true);
  });

  describe('find', () => {
    it('refuses an anonymous listing without touching the database', async () => {
      const ctx = makeCtx();
      await controller.find(ctx);
      expect(ctx.unauthorized).toHaveBeenCalled();
      expect(findMany).not.toHaveBeenCalled();
      expect(dbFindOne).not.toHaveBeenCalled();
    });

    it('answers an anonymous exact playback lookup of public content with the safe projection', async () => {
      dbFindOne.mockResolvedValue(ROW);
      lessonFindFirst.mockResolvedValue(PUBLIC_LESSON);

      const result: any = await controller.find(
        makeCtx({}, { filters: { playback_id: { $eq: 'pb1' } }, populate: '*' })
      );

      expect(result.totalCount).toBe(1);
      expect(result.items[0]).toEqual({
        id: 3,
        documentId: 'a1',
        title: 'T',
        playback_id: 'pb1',
        signed: false,
        isReady: true,
        duration: 10,
        aspect_ratio: '16:9',
        chapters: [],
        lesson: PUBLIC_LESSON,
      });
      expect(findMany).not.toHaveBeenCalled();
    });

    it('answers an empty list when the content is not public', async () => {
      dbFindOne.mockResolvedValue(ROW);
      lessonFindFirst.mockResolvedValue({ ...PUBLIC_LESSON, visibility: 'private' });

      await expect(controller.find(makeCtx({}, { filters: { playback_id: { $eq: 'pb1' } } }))).resolves.toEqual({
        items: [],
        totalCount: 0,
      });
    });

    it('lists only assets the caller owns, with validated filters and the fixed populate', async () => {
      findMany.mockResolvedValue([{ ...ROW, lesson: PUBLIC_LESSON }]);
      count.mockResolvedValue(1);
      const callerFilters = { asset_id: { $in: ['mux-1'] } };

      const result: any = await controller.find(
        makeCtx(USER, {
          filters: callerFilters,
          populate: { lesson: { populate: '*' } },
          pagination: { pageSize: '5000' },
        })
      );

      expect(validateQuery).toHaveBeenCalledWith({ filters: callerFilters }, expect.anything(), { auth: USER.auth });
      expect(sanitizeQuery).toHaveBeenCalled();

      const args = findMany.mock.calls[0][0];
      expect(args.filters.$and[0].$or).toContainEqual({ uploader_user_id: { $eq: 7 } });
      expect(args.filters.$and[1]).toEqual(callerFilters);
      expect(args.limit).toBe(1000);
      expect(args.populate.lesson).toEqual({
        fields: ['documentId', 'visibility', 'blocked', 'verified'],
        populate: { profile: { fields: ['documentId', 'visibility', 'blocked', 'verified'] } },
      });
      expect(count).toHaveBeenCalledWith({ filters: args.filters });

      expect(result.totalCount).toBe(1);
      expect(result.items[0]).not.toHaveProperty('uploader_user_id');
      expect(result.items[0]).toHaveProperty('asset_data');
    });

    it('rejects filters that Strapi refuses', async () => {
      validateQuery.mockRejectedValue(new errors.ValidationError('Invalid key password'));
      await expect(controller.find(makeCtx(USER, { filters: { password: 'x' } }))).rejects.toBeInstanceOf(
        errors.ValidationError
      );
      expect(findMany).not.toHaveBeenCalled();
    });

    it('falls back to the public lookup when a user asks for a playback id they do not own', async () => {
      dbFindOne.mockResolvedValue(ROW);
      lessonFindFirst.mockResolvedValue(PUBLIC_LESSON);

      const result: any = await controller.find(makeCtx(OTHER, { filters: { playback_id: { $eq: 'pb1' } } }));

      expect(findMany).toHaveBeenCalled();
      expect(result.items[0]).not.toHaveProperty('asset_id');
      expect(result.items[0].playback_id).toBe('pb1');
    });

    it('removes duplicate rows', async () => {
      findMany.mockResolvedValue([ROW, { ...ROW }]);
      count.mockResolvedValue(1);
      const result: any = await controller.find(makeCtx(USER));
      expect(result.items).toHaveLength(1);
    });

    it('keeps the unscoped list for the admin panel and site admins', async () => {
      findMany.mockResolvedValue([ROW]);
      count.mockResolvedValue(1);

      for (const state of [ADMIN_PANEL, SITE_ADMIN]) {
        const query = { filters: { title: { $containsi: 't' } } };
        const result: any = await controller.find(makeCtx(state, query));
        expect(result).toEqual({ items: [ROW], totalCount: 1 });
      }
      expect(findMany.mock.calls[0][0]).toMatchObject({ sort: 'createdAt', order: 'desc' });
      expect(validateQuery).not.toHaveBeenCalled();
    });

    it('answers a fixed 500 body when the database fails', async () => {
      findMany.mockRejectedValue(new Error('relation "muxassets" does not exist'));
      const ctx = makeCtx(USER);
      await controller.find(ctx);
      expect(ctx.status).toBe(500);
      expect(JSON.stringify(ctx.body)).not.toContain('muxassets');
      expect(log.error).toHaveBeenCalled();
    });
  });

  describe('count', () => {
    it('refuses anonymous callers', async () => {
      const ctx = makeCtx();
      await controller.count(ctx);
      expect(ctx.unauthorized).toHaveBeenCalled();
      expect(count).not.toHaveBeenCalled();
    });

    it('counts only assets the caller owns', async () => {
      count.mockResolvedValue(4);
      await expect(controller.count(makeCtx(USER))).resolves.toBe(4);
      expect(count.mock.calls[0][0].filters.$and[0].$or).toContainEqual({ uploader_user_id: { $eq: 7 } });
    });

    it('counts everything for admins', async () => {
      count.mockResolvedValue(9);
      await expect(controller.count(makeCtx(ADMIN_PANEL, { filters: {} }))).resolves.toBe(9);
    });
  });

  describe('single reads', () => {
    const owned = { ...ROW, lesson: { profile: { user: { id: 7 } } } };

    it('refuse anonymous callers on upload id, asset id and document id', async () => {
      for (const [action, params] of [
        ['getByUploadId', { uploadId: 'up-1' }],
        ['getByAssetId', { assetId: 'mux-1' }],
        ['findOne', { documentId: 'a1' }],
      ] as const) {
        const ctx = makeCtx({}, {}, params);
        await (controller as any)[action](ctx);
        expect(ctx.unauthorized).toHaveBeenCalled();
      }
      expect(dbFindOne).not.toHaveBeenCalled();
    });

    it('return the row to its owner without relations or the uploader stamp', async () => {
      dbFindOne.mockResolvedValue(owned);

      const result: any = await controller.getByAssetId(makeCtx(USER, {}, { assetId: 'mux-1' }));

      expect(dbFindOne.mock.calls[0][0].where).toEqual({ asset_id: 'mux-1' });
      expect(result.asset_id).toBe('mux-1');
      expect(result).not.toHaveProperty('lesson');
      expect(result).not.toHaveProperty('uploader_user_id');
    });

    it('return the row to the uploader of a not yet attached asset', async () => {
      dbFindOne.mockResolvedValue(ROW);
      const result: any = await controller.getByUploadId(makeCtx(USER, {}, { uploadId: 'up-1' }));
      expect(result.upload_id).toBe('up-1');
    });

    it('answer 404 to another user, without saying whether the asset exists', async () => {
      dbFindOne.mockResolvedValue(owned);
      const ctx = makeCtx(OTHER, {}, { assetId: 'mux-1' });
      await controller.getByAssetId(ctx);
      expect(ctx.notFound).toHaveBeenCalledWith('mux-asset.notFound');
    });

    it('answer 400 for a malformed id', async () => {
      const ctx = makeCtx(USER, {}, { assetId: 'a/b' });
      await controller.getByAssetId(ctx);
      expect(ctx.badRequest).toHaveBeenCalled();
      expect(dbFindOne).not.toHaveBeenCalled();
    });

    it('getByPlaybackId gives a stranger the public projection of public content, else 404', async () => {
      dbFindOne.mockResolvedValue(ROW);
      lessonFindFirst.mockResolvedValue(PUBLIC_LESSON);
      const visible: any = await controller.getByPlaybackId(makeCtx({}, {}, { playbackId: 'pb1' }));
      expect(visible).not.toHaveProperty('asset_id');
      expect(visible.playback_id).toBe('pb1');

      lessonFindFirst.mockResolvedValue(null);
      const ctx = makeCtx({}, {}, { playbackId: 'pb1' });
      await controller.getByPlaybackId(ctx);
      expect(ctx.notFound).toHaveBeenCalled();
    });

    it('keep the legacy lookups for admins', async () => {
      dbFindOne.mockResolvedValue(owned);
      await expect(controller.getByAssetId(makeCtx(ADMIN_PANEL, {}, { assetId: 'mux-1' }))).resolves.toBe(owned);

      mocks.queryAsset.mockResolvedValue(ROW);
      await expect(controller.findOne(makeCtx(SITE_ADMIN, {}, { documentId: 'a1' }))).resolves.toBe(ROW);
    });
  });

  describe('writes (#56)', () => {
    it('answer a fixed 500 body instead of the raw error', async () => {
      dbFindOne.mockResolvedValue(ROW);
      mocks.queryAsset.mockRejectedValue(new Error('duplicate key value violates unique constraint'));
      const ctx = makeCtx(USER, {}, { documentId: 'a1' });
      ctx.request = { body: { title: 'x' } };

      await controller.update(ctx);

      expect(ctx.status).toBe(500);
      expect(JSON.stringify(ctx.body)).not.toContain('duplicate key');
    });
  });

  describe('create (D09-1, D09-1a, D09-1b)', () => {
    const CREATED = { id: 9, documentId: 'n1', title: 'My video', upload_id: 'up-new', uploader_user_id: 7 };
    const HOSTILE_BODY = {
      title: '  My video  ',
      asset_id: 'mux-1',
      playback_id: 'pb1',
      upload_id: 'up-new',
      signed: true,
      isReady: true,
      asset_data: { passthrough: '{"userId":"1"}' },
      lesson: 5,
      uploader_user_id: 99,
    };
    let create: ReturnType<typeof vi.fn>;

    const ctxWithBody = (state: any, body: unknown) => {
      const ctx = makeCtx(state);
      ctx.request = { body };
      ctx.conflict = vi.fn();
      return ctx;
    };

    beforeEach(() => {
      create = vi.fn().mockResolvedValue(CREATED);
      (globalThis as any).strapi.documents = () => ({ create });
    });

    it('refuses an anonymous caller', async () => {
      const ctx = ctxWithBody({}, HOSTILE_BODY);
      await controller.create(ctx);

      expect(ctx.unauthorized).toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    });

    it('stores only the title and the upload id and stamps the caller as uploader', async () => {
      const result: any = await controller.create(ctxWithBody(USER, HOSTILE_BODY));

      expect(dbFindOne).toHaveBeenCalledWith(expect.objectContaining({ where: { upload_id: 'up-new' } }));
      expect(create).toHaveBeenCalledWith({ data: { title: 'My video', upload_id: 'up-new', uploader_user_id: 7 } });
      expect(result.documentId).toBe('n1');
      expect(result).not.toHaveProperty('uploader_user_id');
    });

    it('stores the title alone when no upload id is sent, without a lookup', async () => {
      await controller.create(ctxWithBody(USER, { title: 'Only title' }));

      expect(dbFindOne).not.toHaveBeenCalled();
      expect(create).toHaveBeenCalledWith({ data: { title: 'Only title', uploader_user_id: 7 } });
    });

    it('reads a body wrapped in data', async () => {
      await controller.create(ctxWithBody(USER, { data: { title: 'Wrapped', playback_id: 'pb1' } }));

      expect(create).toHaveBeenCalledWith({ data: { title: 'Wrapped', uploader_user_id: 7 } });
    });

    it('stores the placeholder title when none, a blank or a too short one is sent (D09-1b)', async () => {
      for (const body of [{}, null, { title: '' }, { title: '   ' }, { title: 'ab' }, { title: null }]) {
        create.mockClear();
        const ctx = ctxWithBody(USER, body);
        await controller.create(ctx);
        expect(ctx.badRequest).not.toHaveBeenCalled();
        expect(create).toHaveBeenCalledWith({ data: { title: 'Untitled upload', uploader_user_id: 7 } });
      }
    });

    it('takes the FE upload fallback body (empty title and an upload id) (D09-1a, D09-1b)', async () => {
      await controller.create(ctxWithBody(USER, { title: '', upload_id: 'up-new' }));

      expect(create).toHaveBeenCalledWith({
        data: { title: 'Untitled upload', upload_id: 'up-new', uploader_user_id: 7 },
      });
    });

    it('answers 400 for a title that is not a text or longer than 255 characters, before any lookup', async () => {
      for (const title of [42, { $ne: null }, ['abc'], true, 'x'.repeat(256)]) {
        const ctx = ctxWithBody(USER, { title, upload_id: 'up-new' });
        await controller.create(ctx);
        expect(ctx.badRequest).toHaveBeenCalledWith('title must be a text of at most 255 characters');
      }
      expect(dbFindOne).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    });

    it('answers 400 for a malformed upload id, without a lookup', async () => {
      for (const upload_id of ['', 'a/b', 'up 1', 'x'.repeat(129), 42, { $ne: null }, ['up-1']]) {
        const ctx = ctxWithBody(USER, { title: 'My video', upload_id });
        await controller.create(ctx);
        expect(ctx.badRequest).toHaveBeenCalledWith('upload_id must be a Mux upload id');
      }
      expect(dbFindOne).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    });

    it('answers 409 when another row already has the upload id', async () => {
      dbFindOne.mockResolvedValue({ id: 3 });
      const ctx = ctxWithBody(USER, { title: 'My video', upload_id: 'up-1' });

      await controller.create(ctx);

      expect(ctx.conflict).toHaveBeenCalledWith('mux-asset.uploadIdTaken');
      expect(create).not.toHaveBeenCalled();
    });

    it('does not write the stamp when the host schema has no such attribute', async () => {
      (globalThis as any).strapi.contentType = () => ({ attributes: {} });

      await controller.create(ctxWithBody(USER, HOSTILE_BODY));

      expect(create).toHaveBeenCalledWith({ data: { title: 'My video', upload_id: 'up-new' } });
    });

    it('keeps the full body for admins, without the upload id lookup', async () => {
      await controller.create(ctxWithBody(ADMIN_PANEL, HOSTILE_BODY));
      expect(create).toHaveBeenLastCalledWith({ data: HOSTILE_BODY });

      await controller.create(ctxWithBody(SITE_ADMIN, HOSTILE_BODY));
      expect(create).toHaveBeenLastCalledWith({ data: HOSTILE_BODY });

      expect(dbFindOne).not.toHaveBeenCalled();
    });
  });

  describe('update (D09-3)', () => {
    const ctxWithBody = (state: any, body: unknown) => {
      const ctx = makeCtx(state, {}, { documentId: 'a1' });
      ctx.request = { body };
      return ctx;
    };

    beforeEach(() => {
      mocks.queryAsset.mockResolvedValue(ROW);
    });

    it('refuses an anonymous caller', async () => {
      const ctx = ctxWithBody({}, { title: 'New title' });
      await controller.update(ctx);

      expect(ctx.unauthorized).toHaveBeenCalled();
      expect(mocks.queryAsset).not.toHaveBeenCalled();
    });

    it('lets the uploader change the title', async () => {
      dbFindOne.mockResolvedValue(ROW);

      const result = await controller.update(ctxWithBody(USER, { title: 'New title' }));

      expect(dbFindOne.mock.calls[0][0].where).toEqual({ documentId: 'a1' });
      expect(mocks.queryAsset).toHaveBeenCalledWith(ASSET, 'a1', 'update', { data: { title: 'New title' } });
      expect(result).toEqual({ ok: true });
    });

    it('answers 404 to another user and changes nothing', async () => {
      dbFindOne.mockResolvedValue(ROW);
      const ctx = ctxWithBody(OTHER, { title: 'Hijacked', custom_text_tracks: [] });

      await controller.update(ctx);

      expect(ctx.notFound).toHaveBeenCalledWith('mux-asset.notFound');
      expect(mocks.queryAsset).not.toHaveBeenCalled();
      expect(updateTextTracks).not.toHaveBeenCalled();
    });

    it('answers 404 for a row without a stamp, even to the owner of its lesson', async () => {
      dbFindOne.mockResolvedValue({ ...ROW, uploader_user_id: null, lesson: { profile: { user: { id: 7 } } } });
      const ctx = ctxWithBody(USER, { title: 'New title' });

      await controller.update(ctx);

      expect(ctx.notFound).toHaveBeenCalled();
      expect(mocks.queryAsset).not.toHaveBeenCalled();
    });

    it('answers the same 404 for an unknown asset', async () => {
      dbFindOne.mockResolvedValue(null);
      const ctx = ctxWithBody(USER, { title: 'New title' });

      await controller.update(ctx);

      expect(ctx.notFound).toHaveBeenCalledWith('mux-asset.notFound');
    });

    it('trims the new title and refuses a too short, too long or non-text title before writing anything (DF-603)', async () => {
      dbFindOne.mockResolvedValue(ROW);
      await controller.update(ctxWithBody(USER, { title: '  New title  ' }));
      expect(mocks.queryAsset).toHaveBeenCalledWith(ASSET, 'a1', 'update', { data: { title: 'New title' } });

      for (const title of ['ab', '   ab   ', 'x'.repeat(256), 42, { text: 'abc' }]) {
        vi.mocked(updateTextTracks).mockClear();
        mocks.queryAsset.mockClear();
        mocks.queryAsset.mockResolvedValue(ROW);
        for (const state of [USER, SITE_ADMIN]) {
          const ctx = ctxWithBody(state, { title, custom_text_tracks: [] });
          await controller.update(ctx);
          expect(ctx.badRequest).toHaveBeenCalledWith('title must be a text of 3 to 255 characters');
        }
        expect(updateTextTracks).not.toHaveBeenCalled();
        expect(mocks.queryAsset).not.toHaveBeenCalledWith(ASSET, 'a1', 'update', expect.anything());
      }
    });

    it('keeps the title when none, null or an empty one is sent (DF-603)', async () => {
      dbFindOne.mockResolvedValue(ROW);
      for (const body of [{}, { title: null }, { title: '' }]) {
        const ctx = ctxWithBody(USER, { ...body, custom_text_tracks: [] });
        await expect(controller.update(ctx)).resolves.toEqual({ ok: true });
        expect(ctx.badRequest).not.toHaveBeenCalled();
      }
      expect(mocks.queryAsset).not.toHaveBeenCalledWith(ASSET, 'a1', 'update', expect.anything());
    });

    it('accepts a title of exactly 3 and of exactly 255 characters', async () => {
      dbFindOne.mockResolvedValue(ROW);
      for (const title of ['abc', 'y'.repeat(255)]) {
        await expect(controller.update(ctxWithBody(USER, { title }))).resolves.toEqual({ ok: true });
        expect(mocks.queryAsset).toHaveBeenCalledWith(ASSET, 'a1', 'update', { data: { title } });
      }
    });

    it('keeps the update open for admins, without the uploader lookup', async () => {
      for (const state of [ADMIN_PANEL, SITE_ADMIN]) {
        await expect(controller.update(ctxWithBody(state, { title: 'By admin' }))).resolves.toEqual({ ok: true });
      }

      expect(dbFindOne).not.toHaveBeenCalled();
      expect(mocks.queryAsset).toHaveBeenCalledWith(ASSET, 'a1', 'update', { data: { title: 'By admin' } });
    });
  });
});
