"use client";
import { useEffect, useState, type ReactNode } from "react";
import { MapPin, Phone } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { api, nameOf, type Application } from "@/lib/api";

export type Cv = {
  template: "columns" | "bars" | "rows";
  title: string;
  profile?: string;
  experience: { role: string; company: string; from: string; to: string; points: string[] }[];
  education: { title: string; school: string; from: string; to: string }[];
  skills: string[];
  languages: string[];
};
type Person = { name: string; phone: string | null; city: string };
type Props = { cv: Cv; person: Person };

const initials = (name: string) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((x) => x[0])
    .join("");

// A CV may leave out a date.
const dates = (x: { from: string; to: string }) => [x.from, x.to].filter(Boolean).join(" - ");

const Bullets = ({ items, className = "" }: { items: string[]; className?: string }) => (
  <ul className={"list-disc pl-5 " + className}>
    {items.map((x) => (
      <li key={x}>{x}</li>
    ))}
  </ul>
);

const ColumnHeading = ({ children }: { children: ReactNode }) => (
  <h3 className="mb-4 text-[17px] font-bold tracking-[0.3em] uppercase">{children}:</h3>
);

// Grey header with a round photo, then two columns.
function Columns({ cv, person }: Props) {
  return (
    <div className="flex flex-col text-[13px] leading-relaxed @xl:min-h-[1123px]">
      <header className="flex flex-col items-center gap-6 border-b border-neutral-300 bg-neutral-100 px-8 py-9 text-center @xl:flex-row @xl:gap-16 @xl:px-[70px] @xl:text-left">
        <div className="flex size-40 shrink-0 items-center justify-center rounded-full bg-neutral-300 text-5xl font-semibold text-neutral-600">
          {initials(person.name)}
        </div>
        <div>
          <h2 className="text-[44px] leading-tight font-bold">{person.name}</h2>
          <p className="text-[22px] text-neutral-500">{cv.title}</p>
        </div>
      </header>
      <div className="grid flex-1 @xl:grid-cols-[38%_1fr]">
        <div className="space-y-9 border-neutral-300 px-8 py-10 text-neutral-600 @xl:border-r @xl:px-12">
          <section>
            <ColumnHeading>Contacto</ColumnHeading>
            {person.phone && (
              <p className="flex items-center gap-4">
                <Phone className="size-4" />
                {person.phone}
              </p>
            )}
            {person.city && (
              <p className="flex items-center gap-4">
                <MapPin className="size-4" />
                {person.city}
              </p>
            )}
          </section>
          <section>
            <ColumnHeading>Habilidades</ColumnHeading>
            <Bullets items={cv.skills} className="space-y-1.5" />
          </section>
          <section>
            <ColumnHeading>Educación</ColumnHeading>
            <div className="space-y-4">
              {cv.education.map((e) => (
                <div key={e.title}>
                  <p className="font-bold text-neutral-800 uppercase">{e.school}</p>
                  <p className="font-bold text-neutral-800">
                    {dates(e)}
                  </p>
                  <p>{e.title}</p>
                </div>
              ))}
            </div>
          </section>
          <section>
            <ColumnHeading>Idiomas</ColumnHeading>
            <Bullets items={cv.languages} className="space-y-1.5" />
          </section>
        </div>
        <div className="space-y-9 px-8 py-10 text-neutral-600 @xl:px-11">
          {cv.profile && (
            <section>
              <ColumnHeading>Perfil</ColumnHeading>
              <p className="leading-loose">{cv.profile}</p>
            </section>
          )}
          <section>
            <ColumnHeading>Experiencia</ColumnHeading>
            <div className="space-y-7">
              {cv.experience.map((x) => (
                <div key={x.role + x.company}>
                  <p className="font-bold text-neutral-800 uppercase">
                    {[x.role, dates(x)].filter(Boolean).join(" | ")}
                  </p>
                  <p className="my-1.5 font-bold">{x.company}</p>
                  <Bullets items={x.points} className="space-y-1.5" />
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

const BarSection = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="bg-[#d9e1e6] px-7 py-1.5 text-[15px] font-bold uppercase">{title}</h3>
    <div className="px-3 pt-4 @xl:px-7">{children}</div>
  </section>
);

// Centred name and one column split by pale section bars.
function Bars({ cv, person }: Props) {
  const contact = [person.phone, person.city].filter(Boolean).join(" | ");
  return (
    <div className="space-y-8 px-5 py-12 text-[13.5px] leading-relaxed @xl:min-h-[1123px] @xl:px-9 @xl:py-14">
      <header className="text-center">
        <h2 className="text-[36px] leading-tight font-bold uppercase">{person.name}</h2>
        <p className="text-[15px] font-bold">{cv.title}</p>
        {contact && <p className="mt-4 border-t border-neutral-300 pt-3">{contact}</p>}
      </header>
      {cv.profile && (
        <BarSection title="Resumen">
          <p className="text-justify">{cv.profile}</p>
        </BarSection>
      )}
      <BarSection title="Experiencia laboral">
        <div className="space-y-6">
          {cv.experience.map((x) => (
            <div key={x.role + x.company}>
              <p className="flex flex-wrap justify-between gap-x-4 font-bold">
                <span>
                  {x.role}, {x.company}
                </span>
                <span className="capitalize">
                  {dates(x)}
                </span>
              </p>
              <Bullets items={x.points} />
            </div>
          ))}
        </div>
      </BarSection>
      <BarSection title="Educación">
        <div className="space-y-4">
          {cv.education.map((e) => (
            <div key={e.title}>
              <p className="flex flex-wrap justify-between gap-x-4 font-bold">
                <span>{e.title}</span>
                <span>
                  {dates(e)}
                </span>
              </p>
              <p>{e.school}</p>
            </div>
          ))}
        </div>
      </BarSection>
      <BarSection title="Habilidades clave">
        <Bullets items={cv.skills} className="grid gap-x-8 @xl:grid-cols-3" />
      </BarSection>
      <BarSection title="Idiomas">
        <p>{cv.languages.join(" · ")}</p>
      </BarSection>
    </div>
  );
}

const RowSection = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <div className="h-3 w-40 bg-[#d5dced] @xl:w-60" />
    <h3 className="mt-2 mb-3 text-[20px]">{title}</h3>
    <div className="space-y-2">{children}</div>
  </section>
);

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid gap-x-4 @xl:grid-cols-[222px_1fr]">
    <p className="text-neutral-500">{label}</p>
    <div>{children}</div>
  </div>
);

// "CV" title, label and value rows under short lavender bars, square photo.
function Rows({ cv, person }: Props) {
  return (
    <div className="relative space-y-5 px-7 py-7 text-[13.5px] leading-normal @xl:min-h-[1123px] @xl:px-[62px]">
      <div className="absolute top-6 right-5 flex size-24 items-center justify-center bg-neutral-200 text-3xl text-neutral-500 @xl:size-40 @xl:text-5xl">
        {initials(person.name)}
      </div>
      <h2 className="text-[40px] leading-tight">CV</h2>
      <RowSection title="Datos personales">
        <Row label="Nombre">{person.name}</Row>
        {person.city && <Row label="Ciudad">{person.city}</Row>}
        {person.phone && <Row label="Teléfono">{person.phone}</Row>}
        <Row label="Puesto">{cv.title}</Row>
        {cv.profile && <Row label="Perfil">{cv.profile}</Row>}
      </RowSection>
      <RowSection title="Trayectoria">
        {cv.experience.map((x) => (
          <Row key={x.role + x.company} label={dates(x)}>
            <p className="font-bold">{x.company}</p>
            <p>{x.role}</p>
            {x.points.map((p) => (
              <p key={p} className="text-neutral-500">
                • {p}
              </p>
            ))}
          </Row>
        ))}
      </RowSection>
      <RowSection title="Educación">
        {cv.education.map((e) => (
          <Row key={e.title} label={dates(e)}>
            <p className="font-bold">{e.school}</p>
            <p>{e.title}</p>
          </Row>
        ))}
      </RowSection>
      <RowSection title="Habilidades e idiomas">
        <Row label="Idiomas">{cv.languages.join(", ")}</Row>
        <Row label="Habilidades">{cv.skills.join(", ")}</Row>
      </RowSection>
    </div>
  );
}

const templates = { columns: Columns, bars: Bars, rows: Rows };

// Always white paper, also in dark mode. It reflows when narrower than 36rem.
export function CvDocument({ cv, person }: Props) {
  const Template = templates[cv.template];
  return (
    <article lang="es" className="@container bg-white text-left text-neutral-800">
      <Template cv={cv} person={person} />
    </article>
  );
}

export function CvCard({ application }: { application: Application }) {
  const [cv, setCv] = useState<Cv | null>();
  const [error, setError] = useState("");
  const person = {
    name: nameOf(application),
    phone: application.phone_number,
    city: String(application.details.city || ""),
  };

  useEffect(() => {
    api<Cv | null>(`/api/candidates/${application.candidate_id}/cv`)
      .then(setCv)
      .catch((e) => setError(e.message));
  }, [application.candidate_id]);

  return (
    <Card className="w-fit shrink-0 gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle>CV</CardTitle>
      </CardHeader>
      <CardContent className="px-4">
        {!cv ? (
          <p className="w-[198px] text-sm text-muted-foreground">
            {error || (cv === null ? "No CV yet." : "Loading…")}
          </p>
        ) : (
          <Dialog>
            <div className="relative h-[281px] w-[199px] overflow-hidden rounded-sm border bg-white">
              <div aria-hidden inert className="w-[794px] origin-top-left scale-[0.25]">
                <CvDocument cv={cv} person={person} />
              </div>
              <DialogTrigger
                aria-label={`Open the CV of ${person.name}`}
                className="absolute inset-0 cursor-zoom-in rounded-sm focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              />
            </div>
            <DialogContent
              aria-describedby={undefined}
              className="flex max-h-[calc(100dvh-2rem)] flex-col p-3 sm:max-w-[850px] sm:p-6"
            >
              <DialogHeader>
                <DialogTitle className="pr-8 text-left">CV · {person.name}</DialogTitle>
              </DialogHeader>
              <div tabIndex={0} className="min-h-0 overflow-auto rounded-sm border">
                <div className="mx-auto max-w-[794px]">
                  <CvDocument cv={cv} person={person} />
                </div>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </CardContent>
    </Card>
  );
}
