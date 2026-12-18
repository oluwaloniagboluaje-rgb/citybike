export const CONCERN_CATEGORIES = [
  "Reattempt delivery",
  "Pending delivery",
  "Marked as delivered but not received",
  "Change of address",
  "Provision of alternative phone number",
  "Rider's inappropriate behaviour",
  "Others",
] as const;

export type ConcernCategory = (typeof CONCERN_CATEGORIES)[number];
export type ConcernStatus = "open" | "resolved";
