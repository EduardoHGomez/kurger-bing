"use client";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Application, Conversation, dateOf, display, labels } from "@/lib/api";

const percent = (score: number) => Math.round(score * 100) + "%";
const fields = Object.keys(labels).slice(0, 10);

/** Everything that sent a finished call to review, in plain words. */
export function conflictsOf(call?: Conversation): string[] {
  const e = call?.evaluation;
  if (!e || !call.ended_at) return [];
  const found = (e.rules || [])
    .filter((r) => !r.ok)
    .map((r) => `${labels[r.field]}: ${r.note.toLowerCase()}`);
  const doubts = (e.disagreements || []).map((f) => (labels[f] || display(f)).toLowerCase());
  if (doubts.length) found.push("The judge doubts: " + doubts.join(", "));
  if (e.verified === false) found.push("The judge could not check this call");
  else if (e.confirmed === false) found.push("The candidate did not confirm the recap");
  return found;
}

function Mark({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <Badge
      variant="secondary"
      className={ok ? "bg-chart-2/15 text-[#0b5f56]" : "bg-chart-4/25 text-[#713f12]"}
    >
      {children}
    </Badge>
  );
}

// The recording, what was saved, the fixed rules and the judge's score, side by side.
export function AnswerCheck({ call, a }: { call?: Conversation; a: Application }) {
  if (!call?.ended_at)
    return (
      <p className="rounded-md border p-6 text-sm text-muted-foreground">
        {call ? "The answers are checked when the call ends." : "No calls yet."}
      </p>
    );
  const { check, rules = [], disagreements = [] } = call.evaluation || {};
  const conflicts = conflictsOf(call);
  const recap = check?.answers.find((x) => x.name === "confirmed");
  const threshold = check?.threshold ?? 0.5;
  const score = (value: number) => (
    <span className="flex items-center gap-2">
      <span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
        <span
          className={
            "block h-full rounded-full " + (value >= threshold ? "bg-chart-2" : "bg-chart-4")
          }
          style={{ width: percent(value) }}
        />
      </span>
      {value >= threshold ? (
        <span className="tabular-nums">{percent(value)}</span>
      ) : (
        <Mark ok={false}>{percent(value)}</Mark>
      )}
    </span>
  );
  return (
    <div className="grid gap-4 text-sm">
      <div className="flex gap-3 rounded-md border p-4">
        {conflicts.length ? (
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#a16207]" />
        ) : (
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-chart-2" />
        )}
        <div className="grid gap-1">
          <p className="font-medium">{conflicts.length ? "Needs a check" : "No conflicts"}</p>
          {conflicts.map((c) => (
            <p key={c} className="text-muted-foreground">
              {c}
            </p>
          ))}
        </div>
      </div>
      {call.recording_url && (
        <audio controls src={call.recording_url} aria-label="Call recording" className="w-full" />
      )}
      <div className="overflow-hidden rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Answer</TableHead>
              <TableHead>Saved</TableHead>
              <TableHead>Fixed rule</TableHead>
              <TableHead>LLM judge</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fields.map((field) => {
              const judged = check?.answers.find((x) => x.name === field);
              const rule = rules.find((r) => r.field === field);
              // The judge's copy is what was saved when this call ended.
              const saved = judged ? judged.value : a.details[field];
              return (
                <TableRow key={field}>
                  <TableCell className="text-muted-foreground">{labels[field]}</TableCell>
                  <TableCell className="whitespace-normal first-letter:uppercase">
                    {display(saved)}
                  </TableCell>
                  <TableCell>{rule ? <Mark ok={rule.ok}>{rule.note}</Mark> : "—"}</TableCell>
                  <TableCell>
                    {judged ? (
                      score(judged.score)
                    ) : disagreements.includes(field) ? (
                      <Mark ok={false}>Doubtful</Mark>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            <TableRow>
              <TableCell className="text-muted-foreground">Recap</TableCell>
              <TableCell>{call.confirmed_at ? "Confirmed" : "Not confirmed"}</TableCell>
              <TableCell>—</TableCell>
              <TableCell>{recap ? score(recap.score) : "—"}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
      {check ? (
        <details className="rounded-md border p-4">
          <summary className="cursor-pointer">
            Decisions API log
            <span className="text-muted-foreground">
              {" "}
              · {check.model}, {dateOf(check.at)}, {(check.ms / 1000).toFixed(1)} s
            </span>
          </summary>
          <p className="pt-3 text-muted-foreground">
            The score is how sure the judge is that the answer is yes. Under {percent(threshold)}{" "}
            goes to review.
          </p>
          <ol className="grid gap-3 pt-3">
            {check.answers.map((x) => (
              <li key={x.name} className="flex justify-between gap-6">
                <span>{x.question}</span>
                <span className="tabular-nums">{x.score.toFixed(2)}</span>
              </li>
            ))}
          </ol>
        </details>
      ) : (
        <p className="text-muted-foreground">No judge scores were saved for this call.</p>
      )}
    </div>
  );
}
