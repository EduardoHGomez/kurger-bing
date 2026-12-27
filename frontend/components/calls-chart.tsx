"use client";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { Application } from "@/lib/api";
import { callsByDay, noResults, resultKeys, results } from "@/lib/results";

const days = 14;

export function CallsChart({ apps }: { apps: Application[] }) {
  const calls = callsByDay(apps);
  const data = Array.from({ length: days }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (days - 1 - i));
    return {
      day: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      date: d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" }),
      ...(calls.get(d.toDateString()) || noResults()),
    };
  });
  const shown = resultKeys.filter((k) => data.some((d) => d[k]));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Reached out per day</CardTitle>
        <CardDescription>Calls in the last {days} days, by where the person is now</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={results} className="aspect-auto h-72 w-full">
          <BarChart accessibilityLayer data={data} margin={{ left: 0, right: 0, top: 8 }}>
            <CartesianGrid vertical={false} />
            <YAxis tickLine={false} axisLine={false} allowDecimals={false} width={28} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={10} minTickGap={16} />
            <ChartTooltip
              itemSorter={() => 0}
              content={
                <ChartTooltipContent
                  className="min-w-44"
                  labelFormatter={(_, items) => items[0]?.payload?.date}
                />
              }
            />
            <ChartLegend itemSorter={null} content={<ChartLegendContent />} />
            {shown.map((k) => (
              <Bar
                key={k}
                dataKey={k}
                stackId="a"
                fill={`var(--color-${k})`}
                stroke="var(--card)"
                strokeWidth={1}
                radius={3}
                maxBarSize={36}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
