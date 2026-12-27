"use client";
import { useMemo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Globe } from "@/components/ui/globe";
import { Candidate } from "@/lib/api";
import { cityColor, citiesOf } from "@/lib/cities";

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

export function CitiesCard({ people }: { people: Candidate[] }) {
  const cities = useMemo(() => citiesOf(people.map((p) => p.latest)), [people]);
  const markers = useMemo(() => {
    const labelled = new Set<string>();
    return cities.flatMap((c) => {
      if (!c.location) return [];
      // Cities in one country sit too close to label one by one.
      const first = c.country && !labelled.has(c.country);
      labelled.add(c.country);
      const total = cities.filter((x) => x.country === c.country).reduce((n, x) => n + x.count, 0);
      return {
        id: c.id,
        location: c.location,
        color: rgb(cityColor(c.name)),
        size: Math.min(0.02 + c.count * 0.002, 0.05),
        label: first ? c.country + " " + total : undefined,
      };
    });
  }, [cities]);
  return (
    <section className="grid min-w-0 content-start gap-3">
      <h2 className="flex min-h-8 items-center font-medium">Where candidates are</h2>
      <Card className="py-4">
        <CardContent className="px-4">
          <Globe markers={markers} longitude={-50} className="mx-auto max-w-72" />
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
            {cities.slice(0, 6).map((c) => (
              <div key={c.name} className="flex items-center gap-1.5">
                <i
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: cityColor(c.name) }}
                />
                <dt className="flex-1 truncate text-muted-foreground">{c.name}</dt>
                <dd className="tabular-nums">{c.count}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </section>
  );
}
