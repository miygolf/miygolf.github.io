import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BOOKING_MODES, BOOKING_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from "@/lib/domain";

// The SQL migrations are the source of truth; this fails if the TypeScript copy drifts.
const dir = path.resolve(__dirname, "../supabase/migrations");
const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(path.join(dir, f), "utf8")).join("\n");

function enumValues(name: string): string[] {
  const m = new RegExp(`create type public\\.${name} as enum \\(([^)]*)\\)`).exec(sql);
  if (!m) throw new Error(`enum ${name} not found in migrations`);
  return [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!);
}

describe("TypeScript constants match the database enums", () => {
  it("booking_status", () => expect([...BOOKING_STATUSES]).toEqual(enumValues("booking_status")));
  it("booking_mode", () => expect([...BOOKING_MODES]).toEqual(enumValues("booking_mode")));
  it("payment_status", () => expect([...PAYMENT_STATUSES]).toEqual(enumValues("payment_status")));
  it("payment_method", () => expect([...PAYMENT_METHODS]).toEqual(enumValues("payment_method")));
});
