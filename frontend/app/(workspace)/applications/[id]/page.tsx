"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AnswerCheck, conflictsOf } from "@/components/answer-check";
import { Answers } from "@/components/answers";
import { ChangeHistory } from "@/components/change-history";
import { Status } from "@/components/status";
import { Transcript } from "@/components/transcript";
import { Page, useApplications } from "@/components/workspace";
import {
  api,
  Change,
  Conversation,
  dateOf,
  finished,
  nameOf,
} from "@/lib/api";
import { useLive } from "@/lib/use-live";

export default function ApplicationPage() {
  const { id } = useParams<{ id: string }>();
  const { apps, calls: running, ready, reload } = useApplications();
  const [calls, setCalls] = useState<Conversation[] | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const a = apps.find((x) => x.id === id);

  // Runs again whenever the list refreshes, which happens while a result is pending.
  useEffect(() => {
    let active = true;
    Promise.all([
      api("/api/applications/" + id + "/conversations"),
      api("/api/applications/" + id + "/logs"),
    ])
      .then(([c, l]) => {
        if (!active) return;
        setCalls(c);
        setChanges(l);
      })
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [id, a]);

  // Follow a call here as it is spoken, also one that came by phone.
  const [speaking, setSpeaking] = useState("");
  const open = calls?.find((c) => !c.ended_at)?.id;
  const onCall = running.find((c) => c.conversation_id === open);
  const asked = useRef(0);
  const finishedTurn = useRef(false);
  useLive((m) => {
    if (m.type === "speaking" && m.conversation_id === open) {
      // Keep the finished words on screen until their saved copy arrives.
      finishedTurn.current = !m.text;
      if (m.text) setSpeaking(m.text);
    }
    if (m.type !== "saved" || m.conversation_id !== open) return;
    const mine = ++asked.current;
    api<Conversation>("/api/conversations/" + open)
      .then((c) => {
        // Two answers can come back out of order. Only the last one counts.
        if (mine !== asked.current) return;
        setCalls((all) => all && all.map((x) => (x.id === c.id ? c : x)));
        if (finishedTurn.current) setSpeaking("");
      })
      .catch(() => {});
  });
  // Opened in the middle of a sentence: start from what was already said.
  useEffect(() => setSpeaking(onCall?.speaking || ""), [onCall]);

  if (!a)
    return (
      <Page title={ready ? "Application not found" : "Application"}>
        {ready && (
          <Link href="/applications" className="underline underline-offset-4">
            See all applications
          </Link>
        )}
      </Page>
    );
  const call = calls?.find((c) => c.id === selected) || calls?.[0];
  const live = !!call && call.id === open && !!onCall;
  const review = (status: string) => post("/review?status=" + status);
  async function post(action: string) {
    try {
      await api("/api/applications/" + id + action, "POST");
      setError("");
      await reload();
    } catch (e: any) {
      setError(e.message);
    }
  }
  const latest = apps.find((x) => x.candidate_id === a.candidate_id)?.id === a.id;
  return (
    <Page
      title={
        <span className="flex flex-wrap items-center gap-3">
          {nameOf(a)} <Status a={a} />
        </span>
      }
      action={
        latest &&
        !finished(a) &&
        a.stage !== "call" && (
          <div className="flex gap-2">
            {a.stage === "reach_out" && (
              <Button variant="outline" onClick={() => post("/missed-call")}>
                No answer ({a.missed_calls}/5)
              </Button>
            )}
            <Button asChild>
              <Link href={"/call?candidate=" + a.candidate_id}>
                <Phone />
                Call again
              </Link>
            </Button>
          </div>
        )
      }
    >
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* Stays in view while the transcript grows, with its own scroll on short screens. */}
        <div className="grid gap-6 lg:sticky lg:top-6 lg:max-h-[calc(100svh-3rem)] lg:overflow-y-auto">
          {a.stage === "review" && (
            <Card>
              <CardHeader>
                <CardTitle>Your decision</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-2">
                <ul className="grid gap-1 pb-2 text-sm text-muted-foreground">
                  {conflictsOf(calls?.[0]).map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
                <Button onClick={() => review("qualified")}>Mark qualified</Button>
                <Button variant="outline" onClick={() => review("unqualified")}>
                  Mark unqualified
                </Button>
                <Button variant="outline" onClick={() => review("scheduled")}>
                  Needs another call
                </Button>
              </CardContent>
            </Card>
          )}
          <Answers a={a} />
        </div>
        <Tabs defaultValue="calls" className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TabsList>
              <TabsTrigger value="calls">Calls ({calls?.length ?? a.calls})</TabsTrigger>
              <TabsTrigger value="check">Answer check</TabsTrigger>
              <TabsTrigger value="changes">Change history</TabsTrigger>
            </TabsList>
            {call && calls!.length > 1 && (
              <Select value={call.id} onValueChange={setSelected}>
                <SelectTrigger aria-label="Call">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {calls!.map((c, i) => (
                    <SelectItem key={c.id} value={c.id}>
                      Call {calls!.length - i}, {dateOf(c.created_at)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <TabsContent value="calls" className="grid gap-4">
            {call && (
              <div className="grid gap-1 text-sm">
                <p>
                  {call.summary ||
                    (call.ended_at
                      ? "No summary for this call."
                      : live
                        ? "On the call now."
                        : "Checking the answers…")}
                </p>
                <p className="text-muted-foreground">
                  {dateOf(call.created_at)}
                  {call.confirmed_at && ", confirmed by the candidate"}
                </p>
              </div>
            )}
            {calls && (
              <div className="dark night rounded-md p-6 text-foreground">
                {call ? (
                  <Transcript
                    key={call.id}
                    turns={call.transcript}
                    recording={call.recording_url}
                    live={live}
                    speaking={live ? speaking : ""}
                  />
                ) : (
                  <p className="text-muted-foreground">No calls yet.</p>
                )}
              </div>
            )}
          </TabsContent>
          <TabsContent value="check">
            <AnswerCheck call={call} a={a} />
          </TabsContent>
          <TabsContent value="changes">
            <ChangeHistory changes={changes} calls={calls || []} />
          </TabsContent>
        </Tabs>
      </div>
    </Page>
  );
}
