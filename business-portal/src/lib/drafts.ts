"use client";
// Drafts made without a connection live only in this browser (IndexedDB). They are never posted by themselves:
// each one opens in the normal form for review, and its id becomes the one-time key, so it cannot be saved twice.
export type DraftKind = "expense" | "transaction" | "product";
export interface Draft { id: string; kind: DraftKind; values: Record<string, string>; photo?: Blob; savedAt: string; /** The person last signed in on this phone when it was written. */ owner: string }

function db(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open("business-portal", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("drafts", { keyPath: "id" });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((ok, no) => { const t = d.transaction("drafts", mode), r = f(t.objectStore("drafts")); t.oncomplete = () => { d.close(); ok(r.result); }; t.onerror = () => { d.close(); no(t.error); }; });
}
const changed = () => window.dispatchEvent(new Event("drafts-changed"));
const WHO = "portal-user";
/** Only an opaque id is kept, so that one person's drafts are not shown to the next person on a shared phone. */
export const rememberUser = (id: string) => { try { localStorage.setItem(WHO, id); } catch { /* private mode */ } };
export const draftOwner = () => { try { return localStorage.getItem(WHO) ?? ""; } catch { return ""; } };
export const listDrafts = async () => ((await run("readonly", (s) => s.getAll())) as Draft[]).filter((d) => d.owner === draftOwner()).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
export const loadDraft = async (id: string) => { const d = (await run("readonly", (s) => s.get(id))) as Draft | undefined; return d?.owner === draftOwner() ? d : undefined; };
export const saveDraft = async (d: Draft) => { await run("readwrite", (s) => s.put(d)); changed(); };
export const deleteDraft = async (id: string) => { await run("readwrite", (s) => s.delete(id)); changed(); };
