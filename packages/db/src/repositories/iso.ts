import { type AnyColumn, type SQL, sql } from "drizzle-orm";

/** A timestamptz as the ISO 8601 UTC string the clients use, e.g. 2026-12-15T10:00:00.000Z. */
export const isoTimestamp = (column: AnyColumn | SQL): SQL<string> =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export const isoTimestampOrNull = (column: AnyColumn): SQL<string | null> =>
  sql<string | null>`case when ${column} is null then null else ${isoTimestamp(column)} end`;
