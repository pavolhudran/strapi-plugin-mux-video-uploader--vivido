export declare const DEFAULT_PAGE_SIZE = 100;
export declare const MAX_PAGE_SIZE = 1000;
type Query = Record<string, any>;
export declare const isValidMuxId: (value: unknown) => value is string;
export declare const parseListWindow: (query: Query) => {
    start: number;
    limit: number;
};
export declare const exactPlaybackId: (query: Query) => string | null;
export declare const parseSort: (query: Query) => Record<string, 'asc' | 'desc'>;
export {};
