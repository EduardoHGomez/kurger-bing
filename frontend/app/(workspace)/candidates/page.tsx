"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { createColumnHelper } from "@tanstack/react-table";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable, Features, SortHeader } from "@/components/data-table";
import { Status } from "@/components/status";
import { Page, useApplications } from "@/components/workspace";
import { Candidate, candidatesOf, display, nameOf, statusLabels, statusOf } from "@/lib/api";

const column = createColumnHelper<Features, Candidate>();
const columns = column.columns([
  column.accessor((c) => nameOf(c.latest), {
    id: "name",
    sortFn: "text",
    header: ({ column }) => <SortHeader column={column}>Name</SortHeader>,
    cell: ({ row }) => (
      <Link
        href={"/applications?candidate=" + row.original.id}
        className="underline-offset-4 hover:underline"
      >
        {nameOf(row.original.latest)}
      </Link>
    ),
  }),
  column.accessor((c) => c.latest.phone_number || "—", { id: "phone", header: "Phone" }),
  column.accessor((c) => display(c.latest.details.city), {
    id: "city",
    sortFn: "text",
    header: ({ column }) => <SortHeader column={column}>City</SortHeader>,
  }),
  column.accessor((c) => c.applications.length, {
    id: "applications",
    sortFn: "basic",
    header: ({ column }) => <SortHeader column={column}>Applications</SortHeader>,
  }),
  column.accessor("calls", {
    sortFn: "basic",
    header: ({ column }) => <SortHeader column={column}>Calls</SortHeader>,
  }),
  column.accessor((c) => statusLabels[statusOf(c.latest)] || "", {
    id: "status",
    sortFn: "text",
    header: ({ column }) => <SortHeader column={column}>Latest status</SortHeader>,
    cell: ({ row }) => <Status a={row.original.latest} />,
  }),
  column.display({
    id: "call",
    header: () => <span className="sr-only">Call</span>,
    cell: ({ row }) => (
      <div className="text-right">
        <Button asChild variant="outline" size="sm">
          <Link href={"/call?candidate=" + row.original.id}>
            <Phone />
            Call
          </Link>
        </Button>
      </div>
    ),
  }),
]);

export default function CandidatesPage() {
  const { apps, ready } = useApplications();
  const [query, setQuery] = useState("");
  const people = useMemo(
    () =>
      candidatesOf(apps).filter((c) =>
        [nameOf(c.latest), c.latest.phone_number, c.latest.details.city]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
    [apps, query],
  );
  return (
    <Page title="Candidates">
      <Input
        type="search"
        aria-label="Search candidates"
        placeholder="Search name, phone or city"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="max-w-xs"
      />
      <DataTable
        columns={columns}
        data={people}
        noun="candidates"
        href={(c) => "/applications?candidate=" + c.id}
        empty={!ready ? "Loading…" : apps.length ? "No candidates match." : "No candidates yet."}
      />
    </Page>
  );
}
