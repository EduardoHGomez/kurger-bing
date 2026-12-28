"use client";
import Link from "next/link";
import { createColumnHelper } from "@tanstack/react-table";
import { DataTable, Features } from "@/components/data-table";
import { Status } from "@/components/status";
import { Application, Candidate, nameOf } from "@/lib/api";

const stages: { label: string; statuses: string[]; text?: (a: Application) => string }[] = [
  { label: "Pending to call", statuses: ["pending"], text: () => "Waiting" },
  { label: "On a call", statuses: ["on_call"], text: () => "Live" },
  {
    label: "Call scheduled",
    statuses: ["scheduled"],
    text: (a) => a.calls + (a.calls === 1 ? " call" : " calls"),
  },
  { label: "In review", statuses: ["needs_review"], text: () => "To review" },
  // Shows the result itself: qualified, unqualified, unreachable or withdrawn.
  { label: "Completed", statuses: ["qualified", "unqualified", "unreachable", "withdrawn"] },
];

const column = createColumnHelper<Features, Candidate>();
const columns = column.columns([
  column.display({
    id: "candidate",
    header: "Candidate",
    cell: ({ row }) => (
      <Link
        href={"/applications/" + row.original.latest.id}
        className="underline-offset-4 hover:underline"
      >
        {nameOf(row.original.latest)}
      </Link>
    ),
  }),
  ...stages.map((stage) =>
    column.display({
      id: stage.label,
      header: stage.label,
      cell: ({ row }) => {
        const a = row.original.latest;
        return stage.statuses.includes(a.status) ? (
          <Status a={a}>{stage.text?.(a)}</Status>
        ) : null;
      },
    }),
  ),
]);

// One row per person, one column per stage.
export function StagesTable({ people, empty }: { people: Candidate[]; empty: string }) {
  return (
    <DataTable
      columns={columns}
      data={people}
      empty={empty}
      noun="candidates"
      href={(c) => "/applications/" + c.latest.id}
    />
  );
}
