import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  exactPlaybackId,
  isValidMuxId,
  parseListWindow,
  parseSort,
} from './asset-query';

describe('parseListWindow', () => {
  it('defaults to the first page', () => {
    expect(parseListWindow({})).toEqual({ start: 0, limit: DEFAULT_PAGE_SIZE });
  });

  it('reads pagination[pageSize]/[page] and caps the size', () => {
    expect(parseListWindow({ pagination: { pageSize: '1000', page: '2' } })).toEqual({ start: 1000, limit: 1000 });
    expect(parseListWindow({ pagination: { pageSize: '999999' } })).toEqual({ start: 0, limit: MAX_PAGE_SIZE });
    expect(parseListWindow({ pagination: { pageSize: '0' } })).toEqual({ start: 0, limit: 1 });
  });

  it('reads start/limit in both spellings', () => {
    expect(parseListWindow({ pagination: { start: '40', limit: '20' } })).toEqual({ start: 40, limit: 20 });
    expect(parseListWindow({ start: '10', limit: '5' })).toEqual({ start: 10, limit: 5 });
  });

  it('ignores values that are not whole numbers', () => {
    expect(parseListWindow({ pagination: { pageSize: '-1', page: 'x' } })).toEqual({
      start: 0,
      limit: DEFAULT_PAGE_SIZE,
    });
    expect(parseListWindow({ limit: ['1', '2'] })).toEqual({ start: 0, limit: DEFAULT_PAGE_SIZE });
  });
});

describe('exactPlaybackId', () => {
  it('reads filters[playback_id][$eq] and the short form', () => {
    expect(exactPlaybackId({ filters: { playback_id: { $eq: 'abc123' } } })).toBe('abc123');
    expect(exactPlaybackId({ filters: { playback_id: 'abc123' } })).toBe('abc123');
  });

  it('returns null for any other operator or a malformed id', () => {
    expect(exactPlaybackId({ filters: { playback_id: { $startsWith: 'a' } } })).toBeNull();
    expect(exactPlaybackId({ filters: { playback_id: { $eq: 'a b' } } })).toBeNull();
    expect(exactPlaybackId({ filters: { asset_id: { $eq: 'x' } } })).toBeNull();
    expect(exactPlaybackId({})).toBeNull();
  });
});

describe('parseSort', () => {
  it('defaults to newest first', () => {
    expect(parseSort({})).toEqual({ createdAt: 'desc' });
  });

  it('accepts whitelisted fields in both spellings', () => {
    expect(parseSort({ sort: 'title:asc' })).toEqual({ title: 'asc' });
    expect(parseSort({ sort: 'updatedAt', order: 'asc' })).toEqual({ updatedAt: 'asc' });
  });

  it('falls back for unknown fields and relation paths', () => {
    expect(parseSort({ sort: 'lesson.profile.user.email:asc' })).toEqual({ createdAt: 'desc' });
    expect(parseSort({ sort: ['a', 'b'] })).toEqual({ createdAt: 'desc' });
  });
});

describe('isValidMuxId', () => {
  it('accepts ids and refuses anything else', () => {
    expect(isValidMuxId('01itgOBvgjAbES7Inwvu4kEBtsQ44HFL')).toBe(true);
    expect(isValidMuxId('a/b')).toBe(false);
    expect(isValidMuxId(undefined)).toBe(false);
  });
});
