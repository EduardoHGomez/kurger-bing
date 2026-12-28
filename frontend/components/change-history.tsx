"use client";
import {
  ArrowRight,
  Ban,
  CircleCheck,
  CircleX,
  ClipboardList,
  Eye,
  Flag,
  type LucideIcon,
  Pencil,
  Phone,
  PhoneMissed,
} from "lucide-react";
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
import { Change, clock, Conversation, dateOf, display, labels, statusLabels } from "@/lib/api";

const outcomes = ["stage", "status", "decision", "missed_calls"];
const order = Object.keys(labels);
const values: Record<string, string> = {
  ...statusLabels,
  reach_out: "Reach out",
  call: "Call",
  review: "Review",
  decision: "Decision",
  // Changes made before stage and status were separate.
  submitted: "Pending to call",
  in_progress: "On a call",
  pending_retry: "Call scheduled",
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

const outcomeOf = (changes: Change[]) =>
  changes.find((c) => c.field_name === "decision" && c.new_value != null) ||
  changes.find((c) => c.field_name === "status") ||
  changes[0];
const isResult = (c: Change) =>
  c.field_name === "decision" || ["qualified", "unqualified", "unreachable"].includes(String(c.new_value));

function titleOf({ outcome, changes }: Event) {
  if (outcome) {
    const last =
      outcomeOf(changes);
    if (last.field_name === "missed_calls") return `Missed call ${last.new_value} of 5`;
    return (
      (isResult(last) ? "Result: " : "Moved to ") +
      show(last.field_name, last.new_value)
    );
  }
  const n = changes.length;
  const edited = changes.some((c) => c.previous_value != null);
  return `${n} ${n === 1 ? "answer" : "answers"} ${edited ? "corrected" : "saved"}`;
}

// Results use the same colours as the charts.
const looks: Record<string, [LucideIcon, string]> = {
  qualified: [CircleCheck, "bg-chart-2 text-white"],
  unqualified: [CircleX, "bg-chart-1 text-white"],
  incomplete: [PhoneMissed, "bg-chart-3 text-white"],
  pending_retry: [PhoneMissed, "bg-chart-3 text-white"],
  conflict: [Eye, "bg-chart-4 text-black"],
  scheduled: [PhoneMissed, "bg-chart-3 text-white"],
  needs_review: [Eye, "bg-chart-4 text-black"],
  on_call: [Phone, "bg-[#3b82f6] text-white"],
  human_review: [Eye, "bg-chart-4 text-black"],
  in_progress: [Phone, "bg-[#3b82f6] text-white"],
  unreachable: [PhoneMissed, "bg-[#c2410c] text-white"],
  withdrawn: [Ban, "bg-[#71717a] text-white"],
};
function lookOf({ outcome, changes }: Event): [LucideIcon, string] {
  if (!outcome)
    return changes.some((c) => c.previous_value != null)
      ? [Pencil, "bg-[#db2777] text-white"]
      : [ClipboardList, "bg-[#4d666a] text-white"];
  const last =
    outcomeOf(changes);
  return looks[String(last.new_value)] || [Flag, "bg-muted"];
}

// The agent gives its reason in the tool call that saved the answers.
function reasonOf({ conversation_id, offset_ms }: Change, calls: Conversation[]) {
  const turns = calls.find((c) => c.id === conversation_id)?.transcript;
  const turn = turns?.find(
    (t) => t.speaker === "tool" && t.ms === offset_ms && (t.args?.reason || t.args?.answer),
  );
  // The licence tool keeps the caller's own words instead of a reason.
  return turn && (turn.args!.reason ? String(turn.args!.reason) : `“${turn.args!.answer}”`);
}

export function ChangeHistory({ changes, calls }: { changes: Change[]; calls: Conversation[] }) {
  if (!changes.length)
    return (
      <p className="rounded-md border p-6 text-sm text-muted-foreground">
        No changes yet. Answers appear here as Ana Sof saves them.
      </p>
    );
  return (
    <ItemGroup className="gap-3">
      {eventsOf(changes).map((event) => {
        const first = event.changes[0];
        const [Icon, color] = lookOf(event);
        const reason = !event.outcome && reasonOf(first, calls);
        return (
          <Item key={event.key} variant="outline" role="listitem">
            <ItemMedia variant="icon" className={"border-transparent " + color}>
              <Icon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{titleOf(event)}</ItemTitle>
              <ItemDescription>
                {dateOf(first.created_at)}
                {first.offset_ms !== null && `, ${clock(first.offset_ms)} into the call`}, by{" "}
                {display(first.actor)}
              </ItemDescription>
              {reason && (
                <p lang="es" className="text-sm">
                  {reason}
                </p>
              )}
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
