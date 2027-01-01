import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/health/route";
import { prisma } from "@/lib/prisma";

afterEach(() => vi.restoreAllMocks());

describe("/api/health", () => {
  it("answers ok to anybody while the database does, and nothing more", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("answers 503 without saying why when the database is gone", async () => {
    vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("password for postgres is wrong"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "down" });
    expect(logged).toHaveBeenCalledOnce();
  });
});
