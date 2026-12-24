/** Messages written for people carry SQLSTATE P0001 (business rule) or 42501 (permission). Everything else is logged by code and masked. */
export function friendly(e: { code?: string; message: string }, where: string): string {
  if (e.code === "P0001") return e.message;
  if (e.code === "42501") return "You do not have permission to do this.";
  console.error("[db]", where, e.code ?? "network");
  return e.code === "40P01" || e.code === "40001" ? "Someone else was saving at the same moment. Try again." : "This could not be saved. Nothing was changed. Please try again.";
}
