import { describe, expect, it } from "vitest";
import { canAccess, homePathFor, postLoginPath, safeNextPath, type AccessProfile } from "@/lib/auth/routing";

const coach: AccessProfile = { role: "coach", status: "active" };
const client: AccessProfile = { role: "client", status: "active" };
const statuses = ["pending", "rejected", "suspended"] as const;

describe("homePathFor", () => {
  it("sends signed-out visitors to login", () => expect(homePathFor(null)).toBe("/login"));
  it("sends the coach to the coach dashboard", () => expect(homePathFor(coach)).toBe("/coach/dashboard"));
  it("sends active clients to the client dashboard", () => expect(homePathFor(client)).toBe("/app/dashboard"));
  it.each(statuses)("keeps %s clients on the pending page", (status) => expect(homePathFor({ role: "client", status })).toBe("/pending-approval"));
});

describe("canAccess (access control)", () => {
  it("lets the coach into the coach area only", () => {
    expect(canAccess(coach, "coach")).toBe(true);
    expect(canAccess(coach, "client")).toBe(false);
  });
  it("lets active clients into the client area only", () => {
    expect(canAccess(client, "client")).toBe(true);
    expect(canAccess(client, "coach")).toBe(false);
  });
  it.each(statuses)("blocks %s clients from everything", (status) => {
    expect(canAccess({ role: "client", status }, "client")).toBe(false);
    expect(canAccess({ role: "client", status }, "coach")).toBe(false);
  });
  it("blocks signed-out visitors", () => {
    expect(canAccess(null, "client")).toBe(false);
    expect(canAccess(null, "coach")).toBe(false);
  });
});

describe("safeNextPath (open-redirect protection)", () => {
  it.each(["/app/bookings", "/coach/clients?x=1", "/"])("accepts %s", (p) => expect(safeNextPath(p)).toBe(p));
  it.each(["//evil.com", "https://evil.com", "/\\evil.com", "evil.com", "javascript:alert(1)", "/ok\nSet-Cookie: a=b", "", undefined, 42])("rejects %j", (p) => expect(safeNextPath(p)).toBeNull());
});

describe("postLoginPath", () => {
  it("honours next inside the person's own area", () => {
    expect(postLoginPath(client, "/app/bookings")).toBe("/app/bookings");
    expect(postLoginPath(coach, "/coach/clients")).toBe("/coach/clients");
  });
  it("ignores next that points at the other role's area", () => {
    expect(postLoginPath(client, "/coach/clients")).toBe("/app/dashboard");
    expect(postLoginPath(coach, "/app/bookings")).toBe("/coach/dashboard");
  });
  it("ignores unsafe next values", () => expect(postLoginPath(client, "//evil.com")).toBe("/app/dashboard"));
  it("never lets a pending client deep-link into the app", () => expect(postLoginPath({ role: "client", status: "pending" }, "/app/bookings")).toBe("/pending-approval"));
  it("does not treat lookalike prefixes as areas", () => expect(postLoginPath(client, "/application")).toBe("/app/dashboard"));
});
