// Reads the e2e API's database (apps/api/src/e2e-server.ts) to check what reached the server.
import pg from "pg";

const admin = process.env.TEST_DATABASE_URL ?? "postgres://padel:padel@localhost:5432/padel";
const url = new URL(admin);
url.pathname = "/padel_e2e";

export async function serverQuery<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: url.toString() });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}

/** The event ids the server holds for a match, in server order. */
export const serverEventIds = async (matchId: string) =>
  (
    await serverQuery<{ event_id: string }>(
      "select event_id from match_events where match_id = $1 order by seq",
      [matchId],
    )
  ).map((r) => r.event_id);
