"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Phone, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CallsCalendar } from "@/components/calls-calendar";
import { CallsChart } from "@/components/calls-chart";
import { CitiesCard } from "@/components/cities-card";
import { Notify } from "@/components/notify";
import { PersonSelect } from "@/components/person-select";
import { StagesTable } from "@/components/stages-table";
import { Page, useApplications } from "@/components/workspace";
import { candidatesOf } from "@/lib/api";
import { useSearch } from "@/lib/use-search";

export default function HomePage() {
  const { apps, ready } = useApplications();
  const router = useRouter();
  const [person, setPerson] = useState("new");
  const [day, setDay] = useState<Date | undefined>();
  const [query, setQuery] = useState("");
  const search = useSearch(query);
  const people = useMemo(() => candidatesOf(apps), [apps]);
  const rows = useMemo(() => {
    const called = day
      ? people.filter((p) =>
          p.applications.some((a) =>
            a.called_at.some((at) => new Date(at).toDateString() === day.toDateString()),
          ),
        )
      : people;
    if (!search.ids) return called;
    // Closest match first. A person ranks by their best application.
    const rank = new Map(search.ids.map((id, i) => [id, i]));
    const best = (p: (typeof people)[number]) =>
      Math.min(...p.applications.map((a) => rank.get(a.id) ?? Infinity));
    return called.filter((p) => best(p) < Infinity).sort((a, b) => best(a) - best(b));
  }, [people, day, search.ids]);
  return (
    <Page
      title="Home"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Notify />
          <PersonSelect
            value={person}
            onChange={setPerson}
            className="w-48 data-[size=default]:h-11"
          />
          <Button
            className="h-11 px-8 text-base"
            onClick={() => router.push(person === "new" ? "/call" : "/call?candidate=" + person)}
          >
            <Phone />
            New call
          </Button>
        </div>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <CallsChart apps={apps} />
        <CallsCalendar apps={apps} selected={day} onSelect={setDay} />
        <section className="grid min-w-0 content-start gap-3">
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
            <h2 className="font-medium">
              {day
                ? "Called on " + day.toLocaleDateString("en-US", { month: "long", day: "numeric" })
                : "Candidates status"}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {day && (
                <Button variant="ghost" size="sm" onClick={() => setDay(undefined)}>
                  Show everyone
                </Button>
              )}
              <div className="relative w-72 max-w-full">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  aria-label="Search candidates"
                  placeholder="Try “experience with Rappi”"
                  maxLength={200}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
          </div>
          <StagesTable
            // A new search starts again on page one.
            key={search.ids?.join()}
            people={rows}
            empty={
              !ready
                ? "Loading…"
                : search.error
                  ? search.error
                  : search.active
                    ? "No candidates match."
                    : day
                      ? "Nobody was called that day."
                      : "No candidates yet."
            }
          />
        </section>
        <CitiesCard people={people} />
      </div>
    </Page>
  );
}
