import { describe, expect, it } from "vitest";
import { POOLER_WARNING, poolerWithoutPgbouncer } from "@/lib/database-url";

describe("poolerWithoutPgbouncer", () => {
  it("flags the transaction pooler's port without pgbouncer=true", () => {
    expect(poolerWithoutPgbouncer("postgresql://u:p@aws-0-eu.pooler.supabase.com:6543/postgres")).toBe(true);
    expect(poolerWithoutPgbouncer("postgresql://u:p@aws-0-eu.pooler.supabase.com:6543/postgres?sslmode=require")).toBe(true);
    expect(poolerWithoutPgbouncer("postgresql://u:p@host:6543/postgres?pgbouncer=false")).toBe(true);
  });

  it("leaves alone the pooler with pgbouncer=true, other ports, and nothing at all", () => {
    expect(poolerWithoutPgbouncer("postgresql://u:p@host:6543/postgres?pgbouncer=true")).toBe(false);
    expect(poolerWithoutPgbouncer("postgresql://u:p@host:6543/postgres?sslmode=require&pgbouncer=TRUE")).toBe(false);
    expect(poolerWithoutPgbouncer("postgresql://u:p@host:5432/postgres")).toBe(false);
    expect(poolerWithoutPgbouncer("postgresql://u:p@host/postgres")).toBe(false);
    expect(poolerWithoutPgbouncer(undefined)).toBe(false);
    expect(poolerWithoutPgbouncer("ikke en adresse")).toBe(false);
  });

  it("names the setting in its warning, never a value from it", () => {
    expect(POOLER_WARNING).toContain("pgbouncer=true");
    expect(POOLER_WARNING).not.toMatch(/postgres(ql)?:\/\//);
  });
});
