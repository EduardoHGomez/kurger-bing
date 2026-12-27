"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Answers } from "@/components/answers";
import { PersonSelect } from "@/components/person-select";
import { Transcript } from "@/components/transcript";
import { LiveDot, Page, useApplications } from "@/components/workspace";
import { api, Application, candidatesOf, clock, finished, nameOf, Turn } from "@/lib/api";
import { useCall } from "@/lib/use-call";
import { useLive } from "@/lib/use-live";

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return clock(Math.max(now - since, 0));
}

function Call() {
  const { apps, calls, live, reload } = useApplications();
  const router = useRouter();
  const params = useSearchParams();
  const [person, setPerson] = useState(params.get("candidate") || "new");
  const [phone, setPhone] = useState("");
  const [model, setModel] = useState("gpt-realtime-2.1");
  const [voice, setVoice] = useState<{ configured: boolean } | null>(null);
  const [voiceError, setVoiceError] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [current, setCurrent] = useState<Application>();
  const [seconds, setSeconds] = useState(0);
  // Kept after a failed start, so trying again does not create a second application.
  const created = useRef<{ key: string; id: string } | null>(null);
  const [aid, setAid] = useState("");

  const call = useCall(calls, async () => {
    await reload();
    router.push("/applications/" + created.current!.id);
  });
  const candidate = candidatesOf(apps).find((c) => c.id === person);
  const open = candidate && !finished(candidate.latest) ? candidate.latest : undefined;

  useEffect(() => {
    api("/voice/health")
      .then((c) => {
        setVoice(c);
        setModel(c.model);
      })
      .catch((e) => setVoiceError(e.message));
  }, []);
  const running = call.status === "live" || call.status === "closing";
  const asked = useRef(0);
  const load = async () => {
    const mine = ++asked.current;
    const [c, a] = await Promise.all([
      api("/api/conversations/" + call.cid),
      api("/api/applications/" + aid),
    ]).catch(() => []);
    // Two answers can come back out of order. Only the last one counts.
    if (!c || mine !== asked.current) return;
    setTurns(c.transcript);
    setCurrent(a);
  };
  useLive((m) => {
    if (m.type === "saved" && m.conversation_id === call.cid && running) void load();
  });
  useEffect(() => {
    if (!call.cid || !running) return;
    void load();
  }, [call.cid, running, aid]);
  useEffect(() => {
    if (call.status !== "live") return;
    const began = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - began) / 1000)), 500);
    return () => clearInterval(id);
  }, [call.status]);

  async function application() {
    const key = person === "new" ? "new:" + phone : person;
    if (created.current?.key !== key) {
      const id = open
        ? open.id
        : (
            await api(
              "/api/applications",
              "POST",
              candidate ? { candidate_id: candidate.id } : { phone_number: phone || null },
            )
          ).id;
      created.current = { key, id };
    }
    setAid(created.current!.id);
    return created.current!.id;
  }

  const audio = <audio ref={call.sound} autoPlay className="hidden" />;
  if (running)
    return (
      <Page
        title={current ? nameOf(current) : "New call"}
        action={
          <span className="font-mono text-sm text-muted-foreground">{clock(seconds * 1000)}</span>
        }
      >
        {audio}
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="dark night relative rounded-md text-foreground">
            <div className="h-[calc(100svh-150px)] min-h-96 overflow-y-auto p-6 pb-28">
              <Transcript turns={turns} speaking={call.speaking} live />
            </div>
            <div className="absolute inset-x-0 bottom-5 mx-auto flex w-fit items-center gap-2 rounded-lg border bg-background p-2">
              <Button
                variant="ghost"
                aria-pressed={call.muted}
                disabled={call.status !== "live"}
                onClick={call.toggleMute}
              >
                {call.muted ? <MicOff /> : <Mic />}
                {call.muted ? "Unmute" : "Mute"}
              </Button>
              <Button
                className="bg-white text-black hover:bg-white/90"
                disabled={call.status !== "live"}
                onClick={call.end}
              >
                <PhoneOff />
                {call.status === "closing" ? "Saving the last words…" : "End call"}
              </Button>
            </div>
          </div>
          <Answers a={current} />
        </div>
        {call.error && (
          <p role="alert" className="text-sm text-destructive">
            {call.error}
          </p>
        )}
      </Page>
    );

  const offline = voice && !voice.configured;
  return (
    <Page title="New call">
      {audio}
      <div className="grid items-start gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Start a call</CardTitle>
          <CardDescription>Talk to Ana Sof from this browser.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="person">Who to call</Label>
            <PersonSelect id="person" value={person} onChange={setPerson} className="w-full" />
            {candidate && (
              <p className="text-sm text-muted-foreground">
                {open
                  ? "Continues the open application with the answers already saved."
                  : "The last application is closed, so this call starts a new one."}
              </p>
            )}
          </div>
          {person === "new" && (
            <div className="grid gap-2">
              <Label htmlFor="phone">Phone number (optional)</Label>
              <Input
                id="phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[\s()-]/g, ""))}
                placeholder="+52 or +34 with country code"
              />
            </div>
          )}
          <div className="grid gap-2">
            <Label htmlFor="model">Voice model</Label>
            <Select value={model} onValueChange={setModel}>
              <SelectTrigger id="model" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="gpt-realtime-2.1">GPT-Realtime 2.1</SelectItem>
                <SelectItem value="gpt-live-1.2">GPT-Live 1.2</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button
            size="lg"
            className="h-14 text-base"
            disabled={!voice?.configured || call.status !== "idle"}
            onClick={() => call.start({ application, model, record: false })}
          >
            <Phone />
            {call.status === "connecting" ? "Connecting…" : "Start call"}
          </Button>
          {offline && (
            <p className="text-sm text-muted-foreground">
              Calls are off. Add OPENAI_API_KEY to .env and recreate the agent.
            </p>
          )}
          {(call.error || voiceError) && (
            <p role="alert" className="text-sm text-destructive">
              {call.error || voiceError}
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Incoming calls</CardTitle>
          <CardDescription>
            {live.length
              ? "Ana Sof is on the phone now."
              : "Waiting for calls. They appear here when Ana Sof picks up."}
          </CardDescription>
        </CardHeader>
        {live.length > 0 && (
          <CardContent>
            <ItemGroup className="gap-2">
              {live.map((c) => {
                const a = apps.find((x) => x.id === c.application_id);
                return (
                  <Item key={c.conversation_id} variant="outline" size="sm">
                    <ItemMedia>
                      <LiveDot />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle>{a ? nameOf(a) : "New applicant"}</ItemTitle>
                      <ItemDescription>
                        {a?.phone_number || "Hidden number"}, <Elapsed since={c.began} />
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      <Button asChild size="sm">
                        <Link href={"/applications/" + c.application_id}>Watch live</Link>
                      </Button>
                    </ItemActions>
                  </Item>
                );
              })}
            </ItemGroup>
          </CardContent>
        )}
      </Card>
      </div>
    </Page>
  );
}
export default function CallPage() {
  return (
    <Suspense>
      <Call />
    </Suspense>
  );
}
