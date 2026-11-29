import { describe, expect, it } from "vitest";
import { cleanPath, clip, feedbackSummary } from "@/lib/feedback";
import { KEEP_MS, describeError, forgetError, lastError, rememberError } from "@/lib/caught-error";

describe("feedback's fields", () => {
  it("clips long text and stores nothing for blank", () => {
    expect(clip("  hej  ", 10)).toBe("hej");
    expect(clip("   ", 10)).toBeNull();
    expect(clip(null, 10)).toBeNull();
    expect(clip("abcdefghijkl", 5)).toBe("abcd…");
  });

  it("keeps a path inside the app only", () => {
    expect(cleanPath("/boder?fane=historik")).toBe("/boder?fane=historik");
    expect(cleanPath("https://evil.example")).toBe("/");
    expect(cleanPath("//evil.example")).toBe("/");
    expect(cleanPath("/" + "a".repeat(600))).toHaveLength(500);
  });

  it("sums up a message in its first line", () => {
    expect(feedbackSummary("Første linje\nAnden linje")).toBe("Første linje");
    expect(feedbackSummary("x".repeat(200), 10)).toBe("xxxxxxxxx…");
  });
});

describe("the error caught last", () => {
  it("says an error's name, message, stack and digest", () => {
    const error = new TypeError("x is undefined");
    const text = describeError(error, "12345");
    expect(text.split("\n")[0]).toBe("TypeError: x is undefined");
    expect(text).toContain("Digest: 12345");
    expect(describeError(Object.assign(new Error("Boom"), { digest: "abc" }))).toMatch(/^Boom\n[\s\S]*Digest: abc$/);
    expect(describeError("plain")).toBe("plain");
    expect(describeError({ code: 7 })).toBe('{"code":7}');
    expect(describeError(undefined)).toBe("Ukendt fejl");
  });

  it("is offered for a while, then forgotten", () => {
    forgetError();
    expect(lastError()).toBeNull();
    rememberError("Boom", "/boder", 1_000);
    expect(lastError(1_000 + KEEP_MS)).toEqual({ text: "Boom", path: "/boder" });
    expect(lastError(1_001 + KEEP_MS)).toBeNull();
    rememberError("Boom", "/boder");
    forgetError();
    expect(lastError()).toBeNull();
  });
});
