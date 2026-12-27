"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChartColumn, Workflow } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ApplicationFlow } from "@/components/application-flow";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  const router = useRouter();
  const [view, setView] = useState<"flow" | "days">("flow");
  const pick = (v: typeof view) => ({
    size: "sm" as const,
    variant: view === v ? ("secondary" as const) : ("outline" as const),
    "aria-pressed": view === v,
    onClick: () => setView(v),
  });
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{view === "flow" ? "Application status" : "Reached out per day"}</CardTitle>
        <CardDescription>
          {view === "flow"
            ? "From applying to a result. Click a result to see who is there."
            : `Calls in the last ${days} days, by where the person is now`}
        </CardDescription>
        <CardAction>
          <ButtonGroup aria-label="Chart">
            <Button {...pick("flow")}>
              <Workflow />
              Flow
            </Button>
            <Button {...pick("days")}>
              <ChartColumn />
              By day
            </Button>
          </ButtonGroup>
        </CardAction>
      </CardHeader>
      <CardContent className="relative min-h-72 flex-1">
        <div className="absolute inset-x-6 inset-y-0">
          {view === "flow" ? (
            <ApplicationFlow
              apps={apps}
              onSelect={(status) => router.push("/applications?status=" + status)}
              className="h-full"
            />
          ) : (
            <DayBars apps={apps} />
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function DayBars({ apps }: { apps: Application[] }) {
  const data = useMemo(() => {
    const calls = callsByDay(apps);
    return Array.from({ length: days }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (days - 1 - i));
      return {
        day: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        date: d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" }),
        ...(calls.get(d.toDateString()) || noResults()),
      };
    });
  }, [apps]);
  const shown = resultKeys.filter((k) => data.some((d) => d[k]));
  return (
    <ChartContainer config={results} className="aspect-auto h-full min-h-56 w-full">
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
        {shown.map((k, i) => (
          <Bar
            key={k}
            dataKey={k}
            stackId="a"
            fill={`var(--color-${k})`}
            stroke="var(--card)"
            strokeWidth={1}
            radius={3}
            maxBarSize={32}
            animationBegin={i * 90}
            animationDuration={700}
            animationEasing="ease-out"
          />
        ))}
      </BarChart>
    </ChartContainer>
  );
}
