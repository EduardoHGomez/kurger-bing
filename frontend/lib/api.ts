export type Details = Record<
  string,
  string | boolean | Record<string, number> | null
>;
export type Application = {
  id: string;
  candidate_id: string;
  calls: number;
  called_at: string[];
  details: Details;
  phone_number: string | null;
  status: string;
  decision: string | null;
  created_at: string;
};
export type Turn = {
  speaker: string;
  text: string;
  ms: number;
  args?: Record<string, unknown>;
  result?: Record<string, unknown>;
};
export type Conversation = {
  id: string;
  model: string;
  summary: string;
  recording_url: string | null;
  transcript: Turn[];
  created_at: string;
  ended_at: string | null;
  confirmed_at: string | null;
  evaluation: {
    disagreements?: string[];
    confirmed?: boolean;
    verified?: boolean;
    rules?: { field: string; ok: boolean; note: string }[];
    check?: Check | null;
  } | null;
};
export type Check = {
  model: string;
  threshold: number;
  at: string;
  ms: number;
  answers: { name: string; value: unknown; question: string; score: number }[];
};
export type LiveCall = {
  conversation_id: string;
  application_id: string;
  seconds: number;
};
export type Change = {
  id: string;
  field_name: string;
  previous_value: unknown;
  new_value: unknown;
  actor: string;
  created_at: string;
  offset_ms: number | null;
  conversation_id: string | null;
};
export const labels: Record<string, string> = {
  first_name: "First name",
  last_name: "Surnames",
  country: "Country",
  city: "City",
  postal_code: "Postal code",
  has_license: "Driver’s licence",
  availability: "Availability",
  preferred_schedule: "Preferred shift",
  delivery_experience: "Experience",
  start_date: "Start date",
  status: "Status",
  decision: "Decision",
};
export const display = (x: unknown): string =>
  x == null
    ? "—"
    : typeof x === "boolean"
      ? x
        ? "Yes"
        : "No"
      : typeof x === "object"
        ? Object.entries(x)
            .map(([k, v]) => k + " · " + v + " yr")
            .join(", ") || "No experience"
        : String(x).replaceAll("_", " ");
export const nameOf = (a: Application) =>
  [a.details.first_name, a.details.last_name].filter(Boolean).join(" ") ||
  "New applicant";
export type Candidate = {
  id: string;
  latest: Application;
  applications: Application[];
  calls: number;
};
// The API returns applications newest first, so the first one seen is the latest.
export function candidatesOf(apps: Application[]): Candidate[] {
  const people = new Map<string, Candidate>();
  for (const a of apps) {
    const known = people.get(a.candidate_id);
    if (known) {
      known.applications.push(a);
      known.calls += a.calls;
    } else
      people.set(a.candidate_id, {
        id: a.candidate_id,
        latest: a,
        applications: [a],
        calls: a.calls,
      });
  }
  return [...people.values()];
}
export const finished = (a: Application) =>
  a.status === "completed" || a.status === "withdrawn";
export const statusOf = (a: Application) =>
  a.status === "human_review"
    ? "needs_review"
    : a.status === "pending_retry"
      ? "incomplete"
      : a.decision || a.status;
export const statusLabels: Record<string, string> = {
  submitted: "Pending to call",
  in_progress: "On a call",
  incomplete: "Call scheduled",
  needs_review: "In review",
  qualified: "Qualified",
  unqualified: "Unqualified",
  withdrawn: "Withdrawn",
};
export const dateOf = (s: string) =>
  new Date(s).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export const clock = (ms: number) =>
  [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
export async function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const r = await fetch(path, {
    method,
    cache: "no-store",
    ...(body instanceof FormData
      ? { body }
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  const result = await r.json().catch(() => null);
  if (!r.ok)
    throw new Error(
      typeof result?.detail === "string"
        ? result.detail
        : result?.detail?.[0]?.msg || "Service unavailable. Please try again.",
    );
  return result;
}
