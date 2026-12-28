"use client";
import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ApplicationsTable } from "@/components/applications-table";
import { CvCard } from "@/components/cv";
import { StatusCard } from "@/components/status-card";
import { Page, useApplications } from "@/components/workspace";
import { nameOf, statusLabels } from "@/lib/api";

function Applications() {
  const { apps, ready } = useApplications();
  const router = useRouter();
  const params = useSearchParams();
  const candidate = params.get("candidate");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(params.get("status") || "all");
  const person = candidate && apps.find((a) => a.candidate_id === candidate);
  // A newer application may not have a name yet.
  const named = apps.find((a) => a.candidate_id === candidate && a.details.first_name);
  const rows = useMemo(
    () =>
      apps.filter(
        (a) =>
          (!candidate || a.candidate_id === candidate) &&
          (status === "all" || a.status === status) &&
          [nameOf(a), a.phone_number, a.details.city]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    [apps, candidate, status, query],
  );
  return (
    <Page title="Applications">
      {!candidate && <StatusCard apps={apps} selected={status} onSelect={setStatus} />}
      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          aria-label="Search applications"
          placeholder="Search name, phone or city"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-xs"
        />
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger aria-label="Status" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {Object.entries(statusLabels).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {person && (
          <Button variant="secondary" onClick={() => router.push("/applications")}>
            {nameOf(person)}
            <X aria-label="Show all candidates" />
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <div className="min-w-0 flex-1 space-y-4">
          <ApplicationsTable
            rows={rows}
            empty={
              !ready ? "Loading…" : apps.length ? "No applications match." : "No applications yet."
            }
          />
        </div>
        {person && <CvCard key={candidate} application={named || person} />}
      </div>
    </Page>
  );
}
export default function ApplicationsPage() {
  return (
    <Suspense>
      <Applications />
    </Suspense>
  );
}
