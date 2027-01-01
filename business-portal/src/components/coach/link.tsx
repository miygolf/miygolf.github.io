"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { Select } from "@/components/ui/select";
import { connectCoach, decideCoach, disconnectCoach, saveCoachSetup } from "@/lib/coach/actions";
import type { Result } from "@/lib/result";
import { useHydrated } from "@/lib/use-hydrated";
import { askSync } from "./auto";

function useAct() {
  const router = useRouter(), ready = useHydrated(), [busy, start] = useTransition(), [error, setError] = useState("");
  const act = (f: () => Promise<Result>, then?: () => unknown) => start(async () => {
    setError(""); try { const r = await f(); if (!r.ok) return setError(r.error); if (r.message) toast.success(r.message); await then?.(); router.refresh(); } catch { setError("No answer from the server. Try again."); }
  });
  return { act, busy: busy || !ready, error };
}

export function ConnectForm({ email }: { email?: string }) {
  const { act, busy, error } = useAct(), [mail, setMail] = useState(email ?? ""), [pass, setPass] = useState(""), [ask, setAsk] = useState(false), [code, setCode] = useState("");
  const link = async () => { const r = await connectCoach({ email: mail, password: pass, code }); if (!r.ok && r.fieldErrors?.code) { setAsk(true); setCode(""); } return r; };
  return <form className="max-w-md space-y-4 rounded-xl border bg-card p-4" onSubmit={(e) => { e.preventDefault(); act(link, () => setPass("")); }}>
    <p className="text-sm text-muted-foreground">Sign in with the email and password you use in MIY portal. The password is used once and not kept.</p>
    <div className="space-y-1.5"><Label htmlFor="cl-mail">MIY portal email</Label><Input id="cl-mail" type="email" autoComplete="off" value={mail} onChange={(e) => setMail(e.target.value)} required /></div>
    <div className="space-y-1.5"><Label htmlFor="cl-pass">MIY portal password</Label><PasswordInput id="cl-pass" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} required /></div>
    {ask && <div className="space-y-1.5"><Label htmlFor="cl-code">6-digit code</Label><Input id="cl-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus value={code} onChange={(e) => setCode(e.target.value)} required /></div>}
    {error && <Alert variant="error">{error}</Alert>}
    <Button type="submit" className="w-full" loading={busy}>Link MIY portal</Button>
  </form>;
}

type Opt = { value: string; label: string };
export function SetupForm({ first, coaches, banks, cats, ways, types, now }: { first: boolean; coaches: Opt[]; banks: Opt[]; cats: Opt[]; ways: string[]; types: string[]; now: { coach_id: string; expense_from: string; accounts: Record<string, string>; categories: Record<string, string> } }) {
  const { act, busy, error } = useAct(), [v, setV] = useState(now);
  const pick = (id: string, label: string, value: string, opts: Opt[], on: (x: string) => void, none = "Choose") => <div key={id} className="grid items-center gap-1.5 sm:grid-cols-[11rem_1fr]"><Label htmlFor={id}>{label}</Label><Select id={id} value={value} onChange={(e) => on(e.target.value)}><option value="">{none}</option>{opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></div>;
  return <form className="space-y-5 rounded-xl border bg-card p-4" onSubmit={(e) => { e.preventDefault(); act(() => saveCoachSetup(v), () => askSync({ force: true })); }}>
    <div className="grid gap-3">{pick("cs-coach", "Coach of these lessons", v.coach_id, coaches, (x) => setV({ ...v, coach_id: x }))}</div>
    <fieldset className="grid gap-3"><legend className="mb-2 text-sm font-semibold">Where does the money go?</legend>{ways.map((w, i) => pick(`cs-w${i}`, w === "Other" ? "Other or not given" : w, v.accounts[w] ?? "", banks, (x) => setV({ ...v, accounts: { ...v.accounts, [w]: x } }), "Ask me when it happens"))}</fieldset>
    <fieldset className="grid gap-3"><legend className="mb-2 text-sm font-semibold">Expenses</legend>{pick("cs-from", "Paid from", v.expense_from, [...banks, { value: "owner", label: "My own pocket" }], (x) => setV({ ...v, expense_from: x }))}
      <details className="text-sm"><summary className="min-h-9 cursor-pointer py-1.5 font-medium">Categories</summary><div className="mt-2 grid gap-3">{types.map((t, i) => pick(`cs-c${i}`, t, v.categories[t] ?? "", cats, (x) => setV({ ...v, categories: { ...v.categories, [t]: x } })))}</div></details></fieldset>
    {error && <Alert variant="error">{error}</Alert>}
    <Button type="submit" loading={busy}>{first ? "Save and start" : "Save"}</Button>
    {!first && <p className="text-xs text-muted-foreground">A change counts for new records. What was posted before stays where it is.</p>}
  </form>;
}

export function UpdateNow({ held }: { held?: number }) {
  const router = useRouter(), ready = useHydrated(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const go = async () => {
    setBusy(true); setError(""); const r = await askSync({ force: true, all: !!held }); setBusy(false);
    if (r.state === "error") setError(r.error ?? "The update stopped."); else toast.success(r.state === "busy" ? "Another update is still running. Try again in a minute." : r.posted ? "Updated" : "Nothing new"); router.refresh();
  };
  return <div className="space-y-2"><Button type="button" loading={busy} disabled={!ready} variant={held ? "outline" : "default"} onClick={go}>{held ? `Make these ${held} changes` : "Update now"}</Button>{error && <Alert variant="error">{error}</Alert>}</div>;
}

export interface Check { unit: string; kind: string; label: string; message: string; like?: string }
export function CheckItem({ c, left }: { c: Check; left?: boolean }) {
  const { act, busy, error } = useAct(), say = (a: "ignore" | "retry" | "same" | "new") => act(() => decideCoach(c.unit, a), () => askSync({ force: true }));
  return <li className="space-y-2 px-4 py-3 text-sm"><p className="font-medium [overflow-wrap:anywhere]">{c.label}</p>{c.message && <p className="text-muted-foreground">{c.message}</p>}
    <div className="flex flex-wrap gap-2">{left ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => say("retry")}>Bring in again</Button> : <>
      {c.kind === "student" && c.like && <><Button type="button" size="sm" disabled={busy} onClick={() => say("same")}>Same person</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => say("new")}>Someone else</Button></>}
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => say("ignore")}>Leave it out</Button></>}</div>
    {error && <Alert variant="error">{error}</Alert>}</li>;
}

export function Disconnect() {
  const { act, busy, error } = useAct(), [sure, setSure] = useState(false);
  return <div className="space-y-2">{sure ? <div className="flex flex-wrap items-center gap-2 text-sm"><span>Stop bringing in records? What is posted stays.</span><Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => act(disconnectCoach)}>Remove link</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setSure(false)}>Keep it</Button></div> : <Button type="button" size="sm" variant="outline" onClick={() => setSure(true)}>Remove the link</Button>}{error && <Alert variant="error">{error}</Alert>}</div>;
}
