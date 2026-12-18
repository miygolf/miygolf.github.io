import { describe, expect, it } from "vitest";
import { checkEnv } from "../scripts/check-env.mjs";

const jwt = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.y`;
const good = {
  NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abc",
  SUPABASE_SECRET_KEY: "sb_secret_def",
  NEXT_PUBLIC_SITE_URL: "https://coach.example.com",
  CRON_SECRET: "0123456789abcdef0123",
};

describe("environment check", () => {
  it("accepts a correct production set-up", () => {
    expect(checkEnv(good, { production: true })).toEqual({ errors: [], warnings: [] });
  });
  it("rejects a URL with a path (the classic /rest/v1/ mistake)", () => {
    expect(checkEnv({ ...good, NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co/rest/v1/" }).errors.join()).toMatch(/bare address/);
  });
  it("catches a secret key pasted into the public variable (both key styles)", () => {
    expect(checkEnv({ ...good, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_oops" }).errors.join()).toMatch(/holds a SECRET key/);
    expect(checkEnv({ ...good, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: jwt("service_role") }).errors.join()).toMatch(/holds a SECRET key/);
  });
  it("catches the publishable key in the secret slot", () => {
    expect(checkEnv({ ...good, SUPABASE_SECRET_KEY: "sb_publishable_abc" }).errors.join()).toMatch(/not the publishable key/);
    expect(checkEnv({ ...good, SUPABASE_SECRET_KEY: jwt("anon") }).errors.join()).toMatch(/not the publishable key/);
  });
  it("refuses secrets exposed through a NEXT_PUBLIC_ name", () => {
    expect(checkEnv({ ...good, NEXT_PUBLIC_SUPABASE_SERVICE_KEY: "x" }).errors.join()).toMatch(/sent to every browser/);
  });
  it("is stricter in production", () => {
    const local = { ...good, NEXT_PUBLIC_SITE_URL: "http://localhost:3000", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" };
    expect(checkEnv(local).errors).toEqual([]);
    expect(checkEnv(local, { production: true }).errors.length).toBe(2);
    expect(checkEnv({ ...good, SUPABASE_SECRET_KEY: "" }).warnings.join()).toMatch(/SUPABASE_SECRET_KEY/);
    expect(checkEnv({ ...good, SUPABASE_SECRET_KEY: "" }, { production: true }).errors.join()).toMatch(/SUPABASE_SECRET_KEY/);
  });
  it("needs a long cron secret when one is set, and warns when absent", () => {
    expect(checkEnv({ ...good, CRON_SECRET: "short" }).errors.join()).toMatch(/too short/);
    expect(checkEnv({ ...good, CRON_SECRET: "" }).warnings.join()).toMatch(/CRON_SECRET/);
  });
  it("validates the time zone", () => {
    expect(checkEnv({ ...good, NEXT_PUBLIC_APP_TIMEZONE: "Mars/Olympus" }).errors.join()).toMatch(/time zone/);
    expect(checkEnv({ ...good, NEXT_PUBLIC_APP_TIMEZONE: "Asia/Kuala_Lumpur" }).errors).toEqual([]);
  });
  it("never echoes a secret value", () => {
    const out = JSON.stringify(checkEnv({ ...good, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_TOPSECRET" }));
    expect(out).not.toContain("TOPSECRET");
  });
});
