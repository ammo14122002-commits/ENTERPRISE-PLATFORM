export function nowIso(): string { return new Date().toISOString(); }
export function slugify(input: string): string { return input.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); }
export function isNonEmpty(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }

// JWT module exports
export * from './jwt.js';
