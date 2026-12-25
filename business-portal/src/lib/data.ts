import type { Person } from "./miy-portal";
import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import type { Option } from "@/components/form/fields";
import type { PayChoices } from "@/components/form/payments";
import { createClient } from "@/lib/supabase/server";
import { can, type Access } from "@/lib/auth/access";
import { friendly } from "@/lib/errors";

// Rows come from the database through Row Level Security; their columns are checked by the queries themselves.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
type Res = PromiseLike<{ data: unknown; error: { code?: string; message: string } | null; count?: number | null }>;

export const db = cache(createClient);
const bad = (e: { code?: string; message: string }) => new Error(`query ${e.code ?? "network"}: ${e.message}`);
export async function rows(q: Res): Promise<Row[]> { const { data, error } = await q; if (error) throw bad(error); return (data ?? []) as Row[]; }
export async function paged(q: Res): Promise<{ rows: Row[]; total: number }> {
  const { data, error, count } = await q;
  if (error?.code === "PGRST103") return { rows: [], total: 0 }; // a page past the end
  if (error) throw bad(error);
  return { rows: (data ?? []) as Row[], total: count ?? 0 };
}
/** One record, or the "not found" page: a record someone may not see looks the same as one that does not exist. */
export async function one(q: Res): Promise<Row> { const { data, error } = await q; if (error) { if (error.code === "PGRST116" || error.code === "22P02") notFound(); throw bad(error); } if (!data) notFound(); return data as Row; }
export async function rpc<T = Row>(fn: string, args: Record<string, unknown>): Promise<T> { const { data, error } = await (await db()).rpc(fn, args); if (error) { if (error.code === "P0001") throw new Error(friendly(error, fn)); throw bad(error); } return data as T; }

/** For figures that came with a later database update: null when this database does not have the function yet. */
export async function newer<T = Row>(fn: string, args: Record<string, unknown>): Promise<T | null> {
  const { data, error } = await (await db()).rpc(fn, args);
  if (!error) return data as T;
  if (error.code === "PGRST202") return null;
  if (error.code === "P0001") throw new Error(friendly(error, fn)); throw bad(error);
}

export const SIZE = 25;
export const pageOf = (v: string | undefined) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 100000 ? n : 1; };
export const range = (page: number): [number, number] => [(page - 1) * SIZE, page * SIZE - 1];
/** Text for an ilike filter: characters that mean something to PostgREST or LIKE are removed. */
export const like = (q: string | undefined) => (q ?? "").replace(/[%_,()\\"'*:]/g, " ").trim().slice(0, 60);
export type Search = Promise<Record<string, string | undefined>>;
export const isId = (v: string | undefined): v is string => !!v && /^[0-9a-f-]{36}$/i.test(v);

const opt = (r: Row[], label = "name", hint?: (x: Row) => string): Option[] => r.map((x) => ({ value: x.id, label: x[label], hint: hint?.(x) }));

// ---- lists for forms (each loaded at most once per page)
export const activities = cache(async (): Promise<Row[]> => rows((await db()).from("business_activities").select("id, code, name, is_shared").order("sort")));
export const activityOptions = async (shared = true) => (await activities()).filter((a) => shared || !a.is_shared).map((a) => ({ value: a.code as string, label: a.name as string }));
export const payChoices = cache(async (a: Access): Promise<PayChoices> => {
  if (!can(a, "payments.record", "coaching.payments", "expenses.create", "transactions.create", "banking.view", "payments.refund")) return { methods: [], accounts: [] };
  const d = await db();
  const [m, b] = await Promise.all([rows(d.from("payment_methods").select("code, name").eq("is_active", true).order("sort")), rpc<Row[]>("payment_accounts", { p_business: a.businessId })]);
  return { methods: m.map((x) => ({ value: x.code, label: x.name })), accounts: b.map((x) => ({ value: x.id, label: x.account_name })) };
});
export const customers = cache(async () => opt(await rows((await db()).from("customers").select("id, name, phone, is_walk_in").eq("is_active", true).order("is_walk_in", { ascending: false }).order("name").limit(2000)), "name", (x) => x.phone ?? ""));
export const suppliers = cache(async () => opt(await rows((await db()).from("suppliers").select("id, name, phone").eq("is_active", true).order("name").limit(2000)), "name", (x) => x.phone ?? ""));
export const coaches = cache(async () => opt(await rows((await db()).from("coaches").select("id, display_name").eq("status", "active").order("display_name")), "display_name"));
/** The coach to suggest: the signed-in person when they coach, else the only coach there is. */
export async function myCoach(userId: string): Promise<string> { const l = await rows((await db()).from("coaches").select("id, profile_id").eq("status", "active")); return l.find((x) => x.profile_id === userId)?.id ?? (l.length === 1 ? l[0]!.id : ""); }
export const locations = cache(async () => opt(await rows((await db()).from("inventory_locations").select("id, location_name").eq("is_active", true).order("is_default", { ascending: false }).order("location_name")), "location_name"));
export const expenseCategories = cache(async (): Promise<Option[]> => (await rows((await db()).from("expense_categories").select("id, name, group_name").eq("is_active", true).order("sort"))).map((x) => ({ value: x.id, label: x.name, hint: x.group_name })));
/** Everyone in the customer list, to recognise people who are already here (1000 at a time: the API never sends more). */
export async function people(): Promise<Person[]> {
  const d = await db(), all: Person[] = [];
  for (let n = 0; ; n += 1000) {
    const part = await rows(d.from("customers").select("id, name, phone_key, students(id)").eq("is_walk_in", false).order("id").range(n, n + 999));
    all.push(...part.map((c) => ({ id: c.id as string, name: c.name as string, phone_key: (c.phone_key ?? null) as string | null, student: Array.isArray(c.students) ? c.students.length > 0 : !!c.students })));
    if (part.length < 1000) return all;
  }
}
export const students = cache(async () => (await rows((await db()).from("students").select("id, is_active, customers(name, phone)").eq("is_active", true).limit(2000))).map((s) => ({ value: s.id as string, label: s.customers.name as string, hint: (s.customers.phone ?? "") as string })).sort((a, b) => a.label.localeCompare(b.label)));

export interface ProductChoice { id: string; name: string; sku: string; price: string; stock: number; classification: string; tracked: boolean; pieces: { id: string; label: string; price: string }[] }
/** Products with what can be sold now. Cost is left out on purpose. */
export const products = cache(async (): Promise<ProductChoice[]> => {
  const d = await db();
  const [p, i] = await Promise.all([
    rows(d.from("products").select("id, sku, product_name, selling_price, classification, track_individually").eq("is_active", true).order("product_name").limit(3000)),
    rows(d.from("inventory_items").select("id, product_id, serial_number, condition, listing_price, quantity, is_individual, status").gt("quantity", 0).limit(10000)),
  ]);
  return p.map((x) => {
    const mine = i.filter((y) => y.product_id === x.id);
    return { id: x.id, name: x.product_name, sku: x.sku, price: Number(x.selling_price).toFixed(2), stock: mine.reduce((t, y) => t + Number(y.quantity), 0), classification: x.classification, tracked: x.track_individually,
      pieces: mine.filter((y) => y.is_individual && y.status === "available").map((y, n) => ({ id: y.id, label: [y.serial_number ? `S/N ${y.serial_number}` : `Piece ${n + 1}`, y.condition?.replace(/_/g, " ")].filter(Boolean).join(" · "), price: Number(y.listing_price) > 0 ? Number(y.listing_price).toFixed(2) : Number(x.selling_price).toFixed(2) })) };
  });
});
/** Short-lived private links to files. */
export async function fileLinks(paths: string[]): Promise<Record<string, string>> {
  const list = paths.filter(Boolean); if (!list.length) return {};
  const { data } = await (await db()).storage.from("business-files").createSignedUrls(list, 900);
  return Object.fromEntries((data ?? []).filter((x) => x.signedUrl).map((x) => [x.path as string, x.signedUrl as string]));
}
