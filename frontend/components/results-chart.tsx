"use client";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { Application } from "@/lib/api";
import { noResults, resultKeys, resultOf, results } from "@/lib/results";

export function ResultsChart({ apps }: { apps: Application[] }) {
  const data = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return {
      key: d.toDateString(),
      day: d.toLocaleDateString("en-US", { weekday: "short" }),
      date: d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" }),
      ...noResults(),
    };
  });
  const byDay = new Map(data.map((d) => [d.key, d]));
  for (const a of apps) {
    const row = byDay.get(new Date(a.created_at).toDateString());
    const result = resultOf(a);
    if (row && result) row[result]++;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Screening results</CardTitle>
        <CardDescription>Applications per day, last 7 days</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={results} className="aspect-auto h-72 w-full">
          <AreaChart accessibilityLayer data={data} margin={{ left: 0, right: 16, top: 8 }}>
            <CartesianGrid vertical={false} strokeDasharray="4 4" />
            <YAxis tickLine={false} axisLine={false} allowDecimals={false} width={28} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} />
            <ChartTooltip
              cursor={{ strokeDasharray: "4 4" }}
              content={
                <ChartTooltipContent
                  className="min-w-44 gap-2 rounded-lg px-3 py-2 text-sm"
                  labelFormatter={(_, items) => items[0]?.payload?.date}
                />
              }
            />
            {resultKeys.map((k) => (
              <Area
                key={k}
                dataKey={k}
                type="monotone"
                stackId="a"
                fill={`var(--color-${k})`}
                fillOpacity={0.4}
                stroke={`var(--color-${k})`}
                strokeWidth={1.5}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
