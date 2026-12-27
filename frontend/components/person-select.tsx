"use client";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useApplications } from "@/components/workspace";
import { candidatesOf, nameOf } from "@/lib/api";

export function PersonSelect({
  value,
  onChange,
  className,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  id?: string;
}) {
  const { apps } = useApplications();
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} aria-label="Who to call" className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="new">New person</SelectItem>
        {candidatesOf(apps).map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {nameOf(c.latest)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
