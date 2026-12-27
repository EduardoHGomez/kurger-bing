"use client";
import { createContext, useContext, useMemo } from "react";
import type { DayButton } from "react-day-picker";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import { Card, CardContent } from "@/components/ui/card";
import { Application } from "@/lib/api";
import { callsByDay, resultKeys, results } from "@/lib/results";

type Days = ReturnType<typeof callsByDay>;
const sum = (day: Record<string, number>) => Object.values(day).reduce((n, x) => n + x, 0);
const Calls = createContext<{ days: Days; most: number }>({ days: new Map(), most: 1 });

// The day, with a bar under it like Apple's calendar: longer means more calls.
function Day(props: React.ComponentProps<typeof DayButton>) {
  const { days, most } = useContext(Calls);
  const calls = days.get(props.day.date.toDateString());
  if (!calls) return <CalendarDayButton {...props} />;
  const total = sum(calls);
  const shown = resultKeys.filter((k) => calls[k]);
  const summary =
    `${total} ${total === 1 ? "call" : "calls"}: ` +
    shown.map((k) => `${calls[k]} ${results[k].label.toLowerCase()}`).join(", ");
  return (
    <>
      <CalendarDayButton
        {...props}
        title={summary}
        aria-label={`${props["aria-label"]}, ${summary}`}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute top-full left-1/2 mt-1 flex h-1.5 min-w-1.5 -translate-x-1/2 overflow-hidden rounded-full"
        style={{ width: `${(total / most) * 90}%` }}
      >
        {shown.map((k) => (
          <div key={k} style={{ flexGrow: calls[k], background: results[k].color }} />
        ))}
      </div>
    </>
  );
}
const components = { DayButton: Day };

export function CallsCalendar({
  apps,
  selected,
  onSelect,
}: {
  apps: Application[];
  selected?: Date;
  onSelect: (day?: Date) => void;
}) {
  const value = useMemo(() => {
    const days = callsByDay(apps);
    return { days, most: Math.max(5, ...[...days.values()].map(sum)) };
  }, [apps]);
  return (
    <Card>
      <CardContent>
        <Calls.Provider value={value}>
          <Calendar
            mode="single"
            selected={selected}
            onSelect={onSelect}
            disabled={{ after: new Date() }}
            components={components}
            classNames={{ week: "mt-4 flex w-full" }}
            className="w-full p-0"
          />
        </Calls.Provider>
        <p className="mt-6 text-sm text-muted-foreground">
          Bars show each day’s calls, in the same colors as the chart. Pick a day to see who was
          called.
        </p>
      </CardContent>
    </Card>
  );
}
