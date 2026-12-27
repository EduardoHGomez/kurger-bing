"use client";
import Link from "next/link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Status } from "@/components/status";
import { Application, dateOf, display, nameOf } from "@/lib/api";

export function ApplicationsTable({ rows, empty }: { rows: Application[]; empty: string }) {
  return (
    <div className="overflow-hidden rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Candidate</TableHead>
            <TableHead>City</TableHead>
            <TableHead>Licence</TableHead>
            <TableHead>Calls</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Applied</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((a) => (
            <TableRow key={a.id}>
              <TableCell className="font-medium">
                <Link
                  href={"/applications/" + a.id}
                  className="underline-offset-4 hover:underline"
                >
                  {nameOf(a)}
                </Link>
              </TableCell>
              <TableCell>{display(a.details.city)}</TableCell>
              <TableCell>{display(a.details.has_license)}</TableCell>
              <TableCell>{a.calls}</TableCell>
              <TableCell>
                <Status a={a} />
              </TableCell>
              <TableCell className="text-muted-foreground">{dateOf(a.created_at)}</TableCell>
            </TableRow>
          ))}
          {!rows.length && (
            <TableRow>
              <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                {empty}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
