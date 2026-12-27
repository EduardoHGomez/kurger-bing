"use client";
import Link from "next/link";
import { createColumnHelper } from "@tanstack/react-table";
import { DataTable, Features, SortHeader } from "@/components/data-table";
import { Status } from "@/components/status";
import { Application, dateOf, display, nameOf, statusLabels, statusOf } from "@/lib/api";

const column = createColumnHelper<Features, Application>();
const columns = column.columns([
  column.accessor(nameOf, {
    id: "candidate",
    sortFn: "text",
    header: ({ column }) => <SortHeader column={column}>Candidate</SortHeader>,
    cell: ({ row }) => (
      <Link
        href={"/applications/" + row.original.id}
        className="underline-offset-4 hover:underline"
      >
        {nameOf(row.original)}
      </Link>
    ),
  }),
  column.accessor((a) => display(a.details.city), {
    id: "city",
    sortFn: "text",
    header: ({ column }) => <SortHeader column={column}>City</SortHeader>,
  }),
  column.accessor((a) => display(a.details.has_license), { id: "licence", header: "Licence" }),
  column.accessor("calls", {
    sortFn: "basic",
    header: ({ column }) => <SortHeader column={column}>Calls</SortHeader>,
  }),
  column.accessor((a) => statusLabels[statusOf(a)] || statusOf(a), {
    id: "status",
    sortFn: "text",
    header: ({ column }) => <SortHeader column={column}>Status</SortHeader>,
    cell: ({ row }) => <Status a={row.original} />,
  }),
  column.accessor("created_at", {
    sortFn: "text",
    header: ({ column }) => <SortHeader column={column}>Applied</SortHeader>,
    cell: ({ row }) => (
      <span className="text-muted-foreground">{dateOf(row.original.created_at)}</span>
    ),
  }),
]);

export function ApplicationsTable({ rows, empty }: { rows: Application[]; empty: string }) {
  return (
    <DataTable
      columns={columns}
      data={rows}
      empty={empty}
      noun="applications"
      href={(a) => "/applications/" + a.id}
    />
  );
}
