/**
 * The lesson a visitor chose on the website before they had an account. It is
 * kept with the new account, so confirming the email (even on another device)
 * carries on with that booking. Only our own /book page is accepted.
 */
export function bookingPath(v: unknown): string | null {
  return typeof v === "string" && v.length <= 400 && /^\/book(\?[\w=&%.:+-]*)?$/.test(v) ? v : null;
}

/** Where a person who has just confirmed their sign-up should go, if they came to book. */
export function signupNext(user: { email_confirmed_at?: string; user_metadata?: Record<string, unknown> } | null | undefined): string | null {
  const at = user?.email_confirmed_at ? Date.parse(user.email_confirmed_at) : 0;
  return Date.now() - at < 10 * 60_000 ? bookingPath(user?.user_metadata?.signup_next) : null;
}
