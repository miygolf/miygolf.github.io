import { describe, expect, it } from "vitest";
import { createClientSchema, noteSchema, profileSchema } from "@/lib/clients/schemas";
import { buildSearchFilter, parseListParams, sanitizeSearch, toQueryString } from "@/lib/clients/search";
import { detectAvatarType } from "@/lib/avatar";
import { buildTimeline } from "@/lib/clients/timeline";
import { formatMYR } from "@/lib/money";

describe("profileSchema", () => {
  const base = { fullName: "Alice Tan", phone: "", experienceLevel: "", handicap: "", goals: "" };
  it("accepts blanks as nulls", () => {
    const r = profileSchema.parse(base);
    expect(r).toEqual({ fullName: "Alice Tan", phone: null, experienceLevel: null, handicap: null, goals: null });
  });
  it("parses handicap exactly", () => {
    expect(profileSchema.parse({ ...base, handicap: "12.4" }).handicap).toBe(12.4);
    expect(profileSchema.parse({ ...base, handicap: "-3" }).handicap).toBe(-3);
    expect(profileSchema.parse({ ...base, handicap: "54" }).handicap).toBe(54);
  });
  it.each(["55", "-11", "abc", "12.45", "1e1", "12,5"])("rejects handicap %s", (h) => expect(profileSchema.safeParse({ ...base, handicap: h }).success).toBe(false));
  it("rejects unknown experience levels", () => expect(profileSchema.safeParse({ ...base, experienceLevel: "pro" }).success).toBe(false));
  it("limits goals length", () => expect(profileSchema.safeParse({ ...base, goals: "x".repeat(2001) }).success).toBe(false));
  it("does not let privileged fields through", () => {
    const r = profileSchema.parse({ ...base, role: "coach", status: "active" } as never);
    expect(r).not.toHaveProperty("role");
    expect(r).not.toHaveProperty("status");
  });
});

describe("createClientSchema", () => {
  const base = { fullName: "Bob Lee", email: " BOB@Example.com ", phone: "", experienceLevel: "", method: "invite" as const };
  it("invite needs no password and normalises the email", () => expect(createClientSchema.parse(base).email).toBe("bob@example.com"));
  it("password method enforces the password rule", () => {
    expect(createClientSchema.safeParse({ ...base, method: "password", password: "short" }).success).toBe(false);
    expect(createClientSchema.safeParse({ ...base, method: "password", password: "Fairway99" }).success).toBe(true);
  });
  it("rejects bad email", () => expect(createClientSchema.safeParse({ ...base, email: "nope" }).success).toBe(false));
});

describe("noteSchema", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  it("trims and requires content", () => {
    expect(noteSchema.safeParse({ clientId: id, note: "   " }).success).toBe(false);
    expect(noteSchema.parse({ clientId: id, note: "  hi " }).note).toBe("hi");
  });
  it("requires a uuid", () => expect(noteSchema.safeParse({ clientId: "x", note: "hi" }).success).toBe(false));
});

describe("search", () => {
  it("strips characters that could alter a PostgREST filter", () => {
    expect(sanitizeSearch("a,b)(c*d%e_f\\g\"h")).toBe("a b c d e f g h");
    expect(sanitizeSearch("x),role.eq.coach,(y")).toBe("x role.eq.coach y");
    expect(buildSearchFilter("x),status.eq.active")).not.toContain("),");
  });
  it("handles non-strings and long input", () => {
    expect(sanitizeSearch(undefined)).toBe("");
    expect(sanitizeSearch(["a"])).toBe("");
    expect(sanitizeSearch("a".repeat(200))).toHaveLength(60);
  });
  it("returns no filter for empty queries", () => expect(buildSearchFilter("  ,, ")).toBeNull());
  it("builds an ilike filter over name, email and phone", () => expect(buildSearchFilter("tan")).toBe("full_name.ilike.%tan%,email.ilike.%tan%,phone.ilike.%tan%"));
  it("parses and defaults list params safely", () => {
    expect(parseListParams({})).toEqual({ q: "", status: "all", level: "all", page: 1 });
    expect(parseListParams({ status: "evil", level: "pro", page: "-4" })).toEqual({ q: "", status: "all", level: "all", page: 1 });
    expect(parseListParams({ q: "ali", status: "pending", level: "beginner", page: "3" })).toEqual({ q: "ali", status: "pending", level: "beginner", page: 3 });
    expect(parseListParams({ page: "99999999" }).page).toBe(1);
  });
  it("round-trips the query string", () => {
    expect(toQueryString({ q: "a b", status: "active", page: 2 })).toBe("?q=a+b&status=active&page=2");
    expect(toQueryString({ status: "all", page: 1 })).toBe("");
  });
});

describe("detectAvatarType (real bytes, not file names)", () => {
  it("recognises JPEG, PNG and WebP", () => {
    expect(detectAvatarType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0]))?.mime).toBe("image/jpeg");
    expect(detectAvatarType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.ext).toBe("png");
    expect(detectAvatarType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))?.mime).toBe("image/webp");
  });
  it("rejects scripts, SVG, GIF, executables and empty files", () => {
    for (const s of ["<script>alert(1)</script>", "<svg xmlns=", "GIF89a....", "MZ\x90\x00", "%PDF-1.4"]) expect(detectAvatarType(new TextEncoder().encode(s))).toBeNull();
    expect(detectAvatarType(new Uint8Array())).toBeNull();
  });
});

describe("buildTimeline", () => {
  const t = buildTimeline(
    {
      bookings: [{ id: "b1", starts_at: "2026-12-10T01:00:00Z", status: "completed", lesson_type: "Private lesson", location: "Kwasa" }],
      lessons: [{ id: "l1", lesson_at: "2026-12-10T01:00:00Z", published_at: null }],
      payments: [{ id: "p1", created_at: "2026-12-11T01:00:00Z", amount_sen: 25000, paid_sen: 25000, status: "paid", method: "bank_transfer" }],
      packages: [{ id: "k1", purchased_at: "2026-12-01T01:00:00Z", name: "5-lesson package", total_credits: 5 }],
    },
    formatMYR,
  );
  it("is newest first", () => expect(t.map((e) => e.kind)).toEqual(["payment", "booking", "lesson", "package"]));
  it("formats money exactly and labels methods", () => expect(t[0]).toMatchObject({ title: "Payment RM 250.00", detail: "Bank transfer · received RM 250.00" }));
  it("marks unpublished lessons as not visible to the client", () => expect(t.find((e) => e.kind === "lesson")?.detail).toMatch(/not visible/));
  it("is stable for equal timestamps", () => expect(t.slice(1, 3).map((e) => e.key)).toEqual(["booking:b1", "lesson:l1"]));
});
