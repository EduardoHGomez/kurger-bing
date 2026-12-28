import { Badge } from "@/components/ui/badge";
import { Application, statusLabels } from "@/lib/api";

const tones: Record<string, string> = {
  qualified: "bg-chart-2/15 text-[#0b5f56]",
  unqualified: "bg-chart-1/15 text-[#9a3412]",
  unreachable: "bg-chart-1/15 text-[#9a3412]",
  needs_review: "bg-chart-4/25 text-[#713f12]",
  scheduled: "bg-chart-3/15 text-chart-3",
};
export function Status({ a, children }: { a: Application; children?: React.ReactNode }) {
  const key = a.status;
  return (
    <Badge variant="secondary" className={tones[key]}>
      {children || statusLabels[key] || key}
    </Badge>
  );
}
