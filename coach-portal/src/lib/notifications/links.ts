/** Where a notification leads. Unknown kinds simply have no link. */
export function notificationHref(role: "coach" | "client", entityType: string | null, entityId: string | null): string | null {
  const home = role === "coach" ? "/coach" : "/app";
  switch (entityType) {
    case "booking": return `${home}/bookings`;
    case "lesson": return entityId ? `${home}/lessons/${entityId}` : `${home}/lessons`;
    case "client_drill": return role === "coach" ? "/coach/drills?tab=done" : entityId ? `/app/practice/${entityId}` : "/app/practice";
    case "client_package": return role === "coach" ? (entityId ? `/coach/packages/${entityId}` : "/coach/packages") : "/app/packages";
    default: return null;
  }
}
