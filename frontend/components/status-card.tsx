"use client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Application } from "@/lib/api";
import { noResults, resultKeys, resultOf, results } from "@/lib/results";

export function StatusCard({ apps }: { apps: Application[] }) {
  const count = noResults();
  for (const a of apps) {
    const result = resultOf(a);
    if (result) count[result]++;
  }
  const total = resultKeys.reduce((n, k) => n + count[k], 0);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Application status</CardTitle>
        <CardDescription>{total} applications in total</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div className="flex h-3 overflow-hidden rounded-full bg-muted">
          {resultKeys
            .filter((k) => count[k])
            .map((k) => (
              <Tooltip key={k}>
                <TooltipTrigger asChild>
                  <div
                    style={{ width: `${(count[k] / total) * 100}%`, background: results[k].color }}
                  />
                </TooltipTrigger>
                <TooltipContent
                  sideOffset={8}
                  className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm text-foreground shadow-xl [&>span:has(svg)]:hidden"
                >
                  <i
                    className="size-2.5 rounded-[2px]"
                    style={{ background: results[k].color }}
                  />
                  <span className="text-muted-foreground">{results[k].label}</span>
                  <b className="font-mono font-medium">
                    {Math.round((count[k] / total) * 100)}%
                  </b>
                </TooltipContent>
              </Tooltip>
            ))}
        </div>
        <dl className="grid gap-x-12 gap-y-3 sm:grid-cols-2">
          {resultKeys
            .filter((k) => count[k])
            .map((k) => (
            <div key={k} className="flex items-center gap-2">
              <i
                aria-hidden
                className="size-2.5 rounded-full"
                style={{ background: results[k].color }}
              />
              <dt>{results[k].label}</dt>
              <dd className="ml-auto font-medium tabular-nums">{count[k]}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
