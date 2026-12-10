export const DEFAULT_PAGE_SIZE = 100;
// The FE analytics fallback asks for 1000 of the creator's own assets in one call
export const MAX_PAGE_SIZE = 1000;

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const SORTABLE = ['createdAt', 'updatedAt', 'title', 'id'];

type Query = Record<string, any>;

export const isValidMuxId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);

const toWholeNumber = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 0 ? value : null;
  return typeof value === 'string' && /^\d{1,7}$/.test(value) ? Number(value) : null;
};

// Accepts pagination[page|pageSize|start|limit] and top-level start/limit; everything is capped
export const parseListWindow = (query: Query): { start: number; limit: number } => {
  const pagination = query?.pagination && typeof query.pagination === 'object' ? query.pagination : {};

  const requested =
    toWholeNumber(pagination.pageSize) ??
    toWholeNumber(pagination.limit) ??
    toWholeNumber(query?.limit) ??
    DEFAULT_PAGE_SIZE;
  const limit = Math.min(Math.max(requested, 1), MAX_PAGE_SIZE);

  const page = toWholeNumber(pagination.page);
  const start =
    page && page > 0 ? (page - 1) * limit : (toWholeNumber(pagination.start) ?? toWholeNumber(query?.start) ?? 0);

  return { start, limit };
};

// The one lookup an anonymous caller may make: filters[playback_id][$eq]=<id> (or filters[playback_id]=<id>)
export const exactPlaybackId = (query: Query): string | null => {
  const filter = query?.filters?.playback_id;
  const value = typeof filter === 'string' ? filter : filter && typeof filter === 'object' ? filter.$eq : null;
  return isValidMuxId(value) ? value : null;
};

// "field:dir" or the legacy sort + order pair; own scalar fields only
export const parseSort = (query: Query): Record<string, 'asc' | 'desc'> => {
  const fallback: Record<string, 'asc' | 'desc'> = { createdAt: 'desc' };
  if (typeof query?.sort !== 'string') return fallback;

  const [field, direction] = query.sort.split(':');
  if (!SORTABLE.includes(field)) return fallback;

  const order = (direction ?? (typeof query.order === 'string' ? query.order : 'desc')).toLowerCase();
  return { [field]: order === 'asc' ? 'asc' : 'desc' };
};
