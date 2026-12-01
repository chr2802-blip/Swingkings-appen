/**
 * Supabase's pooler on port 6543 runs in transaction mode: one connection serves many
 * clients, so Prisma's named prepared statements collide ("prepared statement "s0" already
 * exists", seen in production on 2026-11-11) unless the address says `?pgbouncer=true`,
 * which tells Prisma not to keep them. True when `DATABASE_URL` points at that port without
 * it. Pure, and reads nothing but the address it is given.
 */
export function poolerWithoutPgbouncer(databaseUrl: string | undefined): boolean {
  if (!databaseUrl) return false;
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return false;
  }
  if (url.port !== "6543") return false;
  return url.searchParams.get("pgbouncer")?.toLowerCase() !== "true";
}

/** The warning the app logs at start, naming the setting and never its value. */
export const POOLER_WARNING =
  "[database] DATABASE_URL uses the transaction pooler (port 6543) without ?pgbouncer=true: " +
  'queries will fail with "prepared statement already exists". Add pgbouncer=true to DATABASE_URL.';
