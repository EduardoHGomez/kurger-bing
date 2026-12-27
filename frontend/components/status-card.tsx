"use client";
import { ApplicationFlow } from "@/components/application-flow";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Application } from "@/lib/api";

export function StatusCard(props: {
  apps: Application[];
  selected: string;
  onSelect: (status: string) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Application status</CardTitle>
        <CardDescription>
          Hover to see the cities. Click a result to filter the list.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ApplicationFlow {...props} className="h-96" />
      </CardContent>
    </Card>
  );
}
