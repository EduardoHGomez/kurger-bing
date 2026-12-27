"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CallsCalendar } from "@/components/calls-calendar";
import { CallsChart } from "@/components/calls-chart";
import { CitiesCard } from "@/components/cities-card";
import { PersonSelect } from "@/components/person-select";
import { StagesTable } from "@/components/stages-table";
import { Page, useApplications } from "@/components/workspace";
import { candidatesOf } from "@/lib/api";

export default function HomePage() {
  const { apps, ready } = useApplications();
  const router = useRouter();
  const [person, setPerson] = useState("new");
  const [day, setDay] = useState<Date | undefined>();
  const people = useMemo(() => candidatesOf(apps), [apps]);
  const rows = useMemo(
    () =>
      day
        ? people.filter((p) =>
            p.applications.some((a) =>
              a.called_at.some((at) => new Date(at).toDateString() === day.toDateString()),
            ),
          )
        : people,
    [people, day],
  );
  return (
    <Page
      title="Home"
      action={
        <div className="flex flex-wrap gap-2">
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
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="grid min-w-0 gap-6 lg:col-span-2">
          <CallsChart apps={apps} />
          <section className="grid gap-3">
            <div className="flex min-h-8 items-center justify-between">
              <h2 className="font-semibold">
                {day
                  ? "Called on " + day.toLocaleDateString("en-US", { month: "long", day: "numeric" })
                  : "Where everyone is"}
              </h2>
              {day && (
                <Button variant="ghost" size="sm" onClick={() => setDay(undefined)}>
                  Show everyone
                </Button>
              )}
            </div>
            <StagesTable
              people={rows}
              empty={!ready ? "Loading…" : day ? "Nobody was called that day." : "No candidates yet."}
            />
          </section>
        </div>
        <div className="grid min-w-0 gap-6">
          <CallsCalendar apps={apps} selected={day} onSelect={setDay} />
          <CitiesCard people={people} />
        </div>
      </div>
    </Page>
  );
}
