import type { ZodTypeAny, output } from 'zod';

export class HttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

/** Parses a request body with zod, turning validation errors into a 400. */
export function parse<S extends ZodTypeAny>(schema: S, data: unknown): output<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new HttpError(400, `${issue.path.join('.') || 'body'}: ${issue.message}`);
  }
  return r.data;
}

/** Maps Postgres constraint errors to friendly HTTP errors. */
export function pgError(err: any): HttpError | null {
  if (err?.code === '23505') return new HttpError(409, `Already exists (${err.detail ?? err.constraint_name})`);
  if (err?.code === '23503') return new HttpError(409, 'It is still referenced by other records');
  return null;
}

export function csvCell(v: unknown) {
  const s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
