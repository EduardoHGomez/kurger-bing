"use client";
import { useState } from "react";
import Link from "next/link";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Status } from "@/components/status";
import { Page, useApplications } from "@/components/workspace";
import { candidatesOf, display, nameOf } from "@/lib/api";

export default function CandidatesPage() {
  const { apps, ready } = useApplications();
  const [query, setQuery] = useState("");
  const people = candidatesOf(apps).filter((c) =>
    [nameOf(c.latest), c.latest.phone_number, c.latest.details.city]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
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
      <div className="overflow-hidden rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>City</TableHead>
              <TableHead>Applications</TableHead>
              <TableHead>Calls</TableHead>
              <TableHead>Latest status</TableHead>
              <TableHead>
                <span className="sr-only">Call</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {people.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="font-medium">
                  <Link
                    href={"/applications?candidate=" + c.id}
                    className="underline-offset-4 hover:underline"
                  >
                    {nameOf(c.latest)}
                  </Link>
                </TableCell>
                <TableCell>{c.latest.phone_number || "—"}</TableCell>
                <TableCell>{display(c.latest.details.city)}</TableCell>
                <TableCell>{c.applications.length}</TableCell>
                <TableCell>{c.calls}</TableCell>
                <TableCell>
                  <Status a={c.latest} />
                </TableCell>
                <TableCell className="text-right">
                  <Button asChild variant="outline" size="sm">
                    <Link href={"/call?candidate=" + c.id}>
                      <Phone />
                      Call
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {!people.length && (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  {!ready ? "Loading…" : apps.length ? "No candidates match." : "No candidates yet."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </Page>
  );
}
