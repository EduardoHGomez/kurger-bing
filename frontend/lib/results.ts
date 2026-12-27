import type { ChartConfig } from "@/components/ui/chart";
import { Application, statusOf } from "@/lib/api";

// The order here is the stacking order, from the bottom up.
export const results = {
  unqualified: { label: "Unqualified", color: "var(--chart-1)" },
  qualified: { label: "Qualified", color: "var(--chart-2)" },
  incomplete: { label: "Incomplete", color: "var(--chart-3)" },
  needs_review: { label: "Needs review", color: "var(--chart-4)" },
} satisfies ChartConfig;
export type Result = keyof typeof results;
export const resultKeys = Object.keys(results) as Result[];
export const noResults = (): Record<Result, number> => ({
  unqualified: 0,
  qualified: 0,
  incomplete: 0,
  needs_review: 0,
});
// Calls still open count as incomplete. Withdrawn applications have no result.
export function resultOf(a: Application): Result | null {
  const s = statusOf(a);
  if (s === "withdrawn") return null;
  return s in results ? (s as Result) : "incomplete";
}
