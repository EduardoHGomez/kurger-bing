"use client";
import { ArrowRight, ClipboardList, Flag, Pencil } from "lucide-react";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Change, clock, dateOf, display, labels, statusLabels } from "@/lib/api";

const outcomes = ["status", "decision"];
const order = Object.keys(labels);
const values: Record<string, string> = {
  ...statusLabels,
  pending_retry: "Call again",
  human_review: "In review",
  completed: "Completed",
  conflict: "Answers don’t match",
  incomplete: "Incomplete",
};
const show = (field: string, value: unknown) => {
  if (value == null) return "Not set";
  if (outcomes.includes(field)) return values[String(value)] || display(value);
  if (field === "start_date")
    return new Date(value + "T00:00").toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  const text = display(value);
  return text[0].toUpperCase() + text.slice(1);
};

type Event = { key: string; outcome: boolean; changes: Change[] };

// Everything saved in one go is one event. The API returns changes newest first.
function eventsOf(changes: Change[]): Event[] {
  const events: Event[] = [];
  for (const c of changes) {
    const outcome = outcomes.includes(c.field_name);
    const last = events.at(-1);
    const near = last?.changes[0];
    if (
      last &&
      near &&
      last.outcome === outcome &&
      near.actor === c.actor &&
      near.conversation_id === c.conversation_id &&
      near.offset_ms === c.offset_ms &&
      Math.abs(+new Date(near.created_at) - +new Date(c.created_at)) < 2000
    )
      last.changes.push(c);
    else events.push({ key: c.id, outcome, changes: [c] });
  }
  for (const e of events)
    e.changes.sort((a, b) => order.indexOf(a.field_name) - order.indexOf(b.field_name));
  return events;
}

function titleOf({ outcome, changes }: Event) {
  if (outcome) {
    const last =
      changes.find((c) => c.field_name === "decision" && c.new_value != null) || changes[0];
    return (last.field_name === "decision" ? "Result: " : "Moved to ") +
      show(last.field_name, last.new_value);
  }
  const n = changes.length;
  const edited = changes.some((c) => c.previous_value != null);
  return `${n} ${n === 1 ? "answer" : "answers"} ${edited ? "corrected" : "saved"}`;
}

export function ChangeHistory({ changes }: { changes: Change[] }) {
  if (!changes.length)
    return (
      <p className="rounded-md border p-6 text-sm text-muted-foreground">
        No changes yet. Answers appear here as Ana Sofía saves them.
      </p>
    );
  return (
    <ItemGroup className="gap-3">
      {eventsOf(changes).map((event) => {
        const first = event.changes[0];
        const edited = event.changes.some((c) => c.previous_value != null);
        const Icon = event.outcome ? Flag : edited ? Pencil : ClipboardList;
        return (
          <Item key={event.key} variant="outline" role="listitem">
            <ItemMedia variant="icon">
              <Icon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{titleOf(event)}</ItemTitle>
              <ItemDescription>
                {dateOf(first.created_at)}
                {first.offset_ms !== null && `, ${clock(first.offset_ms)} into the call`}, by{" "}
                {display(first.actor)}
              </ItemDescription>
            </ItemContent>
            <ItemFooter>
              <Table>
                <TableBody>
                  {event.changes.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="w-2/5 pl-0 text-muted-foreground">
                        {labels[c.field_name] || display(c.field_name)}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <span className="flex flex-wrap items-center gap-2">
                          {c.previous_value != null && (
                            <>
                              <span className="text-muted-foreground">
                                {show(c.field_name, c.previous_value)}
                              </span>
                              <ArrowRight
                                aria-label="changed to"
                                className="size-3.5 text-muted-foreground"
                              />
                            </>
                          )}
                          <span className="font-medium">{show(c.field_name, c.new_value)}</span>
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ItemFooter>
          </Item>
        );
      })}
    </ItemGroup>
  );
}
