"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardContent } from "@/components/ui/card";
import { ApplicationsTable } from "@/components/applications-table";
import { PersonSelect } from "@/components/person-select";
import { ResultsChart } from "@/components/results-chart";
import { StatusCard } from "@/components/status-card";
import { Page, useApplications } from "@/components/workspace";

export default function HomePage() {
  const { apps, ready } = useApplications();
  const router = useRouter();
  const [person, setPerson] = useState("new");
  const [day, setDay] = useState<Date | undefined>();
  const rows = day
    ? apps.filter((a) => new Date(a.created_at).toDateString() === day.toDateString())
    : apps.slice(0, 8);
  return (
    <Page title="Home">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="dark night flex min-h-64 flex-col justify-end gap-6 rounded-xl p-6 text-foreground">
          <div>
            <p className="text-sm text-muted-foreground">Sofía</p>
            <p lang="es" className="mt-1 max-w-xl text-2xl leading-snug">
              Hola, soy Sofía, la asistente virtual de Grupo Sazón. ¿Tienes un minuto para hablar de
              tu solicitud?
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <PersonSelect
              value={person}
              onChange={setPerson}
              className="w-full data-[size=default]:h-14 sm:w-64"
            />
            <Button
              className="h-14 bg-white text-lg text-black hover:bg-white/90 sm:flex-1"
              onClick={() =>
                router.push(person === "new" ? "/call" : "/call?candidate=" + person)
              }
            >
              <Phone className="size-5" />
              New call
            </Button>
          </div>
        </section>
        <StatusCard apps={apps} />
        <ResultsChart apps={apps} />
        <Card>
          <CardContent>
            <Calendar
              mode="single"
              selected={day}
              onSelect={setDay}
              disabled={{ after: new Date() }}
              modifiers={{ busy: apps.map((a) => new Date(a.created_at)) }}
              modifiersClassNames={{ busy: "[&>button]:font-extrabold" }}
              className="w-full p-0 [--cell-size:--spacing(9)]"
            />
            <p className="mt-3 text-sm text-muted-foreground">
              Days in bold have applications. Pick one to see them below.
            </p>
          </CardContent>
        </Card>
      </div>
      <section className="grid gap-3">
        <div className="flex min-h-9 items-center justify-between">
          <h2 className="font-semibold">
            {day
              ? "Applications on " +
                day.toLocaleDateString("en-US", { month: "long", day: "numeric" })
              : "Latest applications"}
          </h2>
          {day && (
            <Button variant="ghost" size="sm" onClick={() => setDay(undefined)}>
              Clear date
            </Button>
          )}
        </div>
        <ApplicationsTable
          rows={rows}
          empty={!ready ? "Loading…" : day ? "No applications that day." : "No applications yet."}
        />
      </section>
    </Page>
  );
}
