import type { ChartConfig } from "@/components/ui/chart";
import { Application, statusLabels, statusOf } from "@/lib/api";

// The order here is the stacking order, from the bottom up.
export const results = {
  unqualified: { label: statusLabels.unqualified, color: "var(--chart-1)" },
  qualified: { label: statusLabels.qualified, color: "var(--chart-2)" },
  incomplete: { label: statusLabels.incomplete, color: "var(--chart-3)" },
  needs_review: { label: statusLabels.needs_review, color: "var(--chart-4)" },
  in_progress: { label: statusLabels.in_progress, color: "#a1a1aa" },
  submitted: { label: statusLabels.submitted, color: "#d4d4d8" },
  withdrawn: { label: statusLabels.withdrawn, color: "#71717a" },
} satisfies ChartConfig;
export type Result = keyof typeof results;
export const resultKeys = Object.keys(results) as Result[];
export const noResults = () =>
  Object.fromEntries(resultKeys.map((k) => [k, 0])) as Record<Result, number>;
export function resultOf(a: Application): Result | null {
  const s = statusOf(a);
  return s in results ? (s as Result) : null;
}

// Calls per day, split by where each person is now. Keys come from toDateString().
export function callsByDay(apps: Application[]) {
  const days = new Map<string, Record<Result, number>>();
  for (const a of apps) {
    const result = resultOf(a);
    if (!result) continue;
    for (const at of a.called_at) {
      const key = new Date(at).toDateString();
      const day = days.get(key) || noResults();
      day[result]++;
      days.set(key, day);
    }
  }
  return days;
}
