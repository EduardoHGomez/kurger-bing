"use client";
import { useMemo } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Globe } from "@/components/ui/globe";
import { Candidate } from "@/lib/api";
import { citiesOf } from "@/lib/cities";

export function CitiesCard({ people }: { people: Candidate[] }) {
  const cities = useMemo(() => citiesOf(people.map((p) => p.latest)), [people]);
  const markers = useMemo(() => {
    const labelled = new Set<string>();
    return cities.flatMap((c) => {
      if (!c.location) return [];
      // Cities in one country sit too close to label one by one.
      const first = c.country && !labelled.has(c.country);
      labelled.add(c.country);
      const total = cities
        .filter((x) => x.country === c.country)
        .reduce((n, x) => n + x.count, 0);
      return {
        id: c.id,
        location: c.location,
        size: Math.min(0.02 + c.count * 0.002, 0.05),
        label: first ? c.country + " " + total : undefined,
      };
    });
  }, [cities]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Where candidates are</CardTitle>
        <CardDescription>By the city they want to deliver in</CardDescription>
      </CardHeader>
      <CardContent>
        <Globe markers={markers} longitude={-50} className="-my-4 max-w-80" />
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          {cities.slice(0, 8).map((c) => (
            <div key={c.name} className="flex justify-between gap-2">
              <dt className="truncate text-muted-foreground">{c.name}</dt>
              <dd className="font-medium tabular-nums">{c.count}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
