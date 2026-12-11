import type { JsonClient } from "./http.js";

/**
 * Helpers for Opendatasoft Explore API v2.1 datasets (BOAMP and DECP both live on it).
 * Every value from a tool argument goes through `str`, `date` or `prefix` before it
 * reaches an ODSQL clause, so arguments cannot change the shape of the query.
 */
export const odsql = {
  /** A string literal: double quotes and backslashes are dropped, length is capped. */
  str: (v: string) => `"${v.replace(/["\\]/g, "").trim().slice(0, 200)}"`,
  /** A date literal from YYYY-MM-DD. */
  date: (v: string) => `date'${v.replace(/[^0-9-]/g, "").slice(0, 10)}'`,
  /** A `like` pattern matching values that start with v (letters, digits and dashes only). */
  prefix: (v: string) => `"${v.replace(/[^\p{L}\p{N}-]/gu, "").slice(0, 40)}*"`,
};

export interface OdsResponse<T> {
  total_count: number;
  results: T[];
}

export interface OdsQuery {
  where?: string[];
  select?: string;
  groupBy?: string;
  orderBy?: string;
  limit?: number;
  offset?: number;
}

/** Thin client for one Opendatasoft dataset. */
export class OdsDataset {
  constructor(private http: JsonClient) {}

  records<T>(q: OdsQuery): Promise<OdsResponse<T>> {
    const where = q.where?.filter(Boolean) ?? [];
    return this.http.get<OdsResponse<T>>("/records", {
      where: where.length ? where.map((w) => `(${w})`).join(" and ") : undefined,
      select: q.select,
      group_by: q.groupBy,
      order_by: q.orderBy,
      limit: q.limit,
      offset: q.offset,
    });
  }
}

/** Keeps only defined, non-empty values, dropping the DECP "CDL" placeholder for blank cells. */
export function clean<T extends Record<string, unknown>>(o: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null || v === "" || v === "CDL") continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out as Partial<T>;
}
