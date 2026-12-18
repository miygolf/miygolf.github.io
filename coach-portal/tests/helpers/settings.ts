import { availabilityRuleSchema } from "@/lib/settings/schemas";
export const addAvailabilityCheck = (v: unknown) => ({ ok: availabilityRuleSchema.safeParse(v).success });
