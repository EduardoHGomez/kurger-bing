"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, Download, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clock, Turn } from "@/lib/api";

const speakers: Record<string, string> = {
  candidate: "Candidate",
  assistant: "Ana Sofía",
  tool: "Tool call",
};

const label = "font-mono text-xs tracking-wide text-muted-foreground uppercase";

function Json({ value }: { value: unknown }) {
  const parts = (JSON.stringify(value, null, 2) ?? "").split(/("(?:\\.|[^"\\])*"(?:\s*:)?)/);
  return parts.map((p, i) => (
    <span
      key={i}
      className={
        !p.startsWith('"') ? "" : p.endsWith(":") ? "text-[#d9a6f5]" : "text-[#8fd3c7]"
      }
    >
      {p}
    </span>
  ));
}

function ToolCall({ turn }: { turn: Turn }) {
  // Calls saved before arguments were recorded only have text.
  const [name, ...rest] = turn.text.split(" · ");
  const failed = turn.result && ("error" in turn.result || turn.result.success === false);
  return (
    <div className="mt-1 rounded-md border bg-muted p-4 font-mono text-sm">
      <pre className="overflow-x-auto whitespace-pre-wrap break-words">
        {name}({turn.args && <Json value={{ ...turn.args, reason: undefined }} />})
      </pre>
      {typeof turn.args?.reason === "string" && (
        <p lang="es" className="mt-3 border-l-2 border-[#d9a6f5] pl-3 font-sans">
          <span lang="en" className="block text-xs text-muted-foreground">
            Reason
          </span>
          {turn.args.reason}
        </p>
      )}
      {turn.result || rest.length ? (
        <details className="group mt-3" open={!!failed}>
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-xs text-muted-foreground [&::-webkit-details-marker]:hidden">
            {failed ? <span className="text-[#ff8847]">Failed</span> : "Response"}
            <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
          </summary>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words">
            {turn.result ? <Json value={turn.result} /> : rest.join(" · ")}
          </pre>
        </details>
      ) : null}
    </div>
  );
}

const bars = 110;
function Wave({
  levels,
  start,
  end,
  time,
  active,
  onToggle,
  url,
  color,
}: {
  levels: number[];
  start: number;
  end: number;
  time: number;
  active: boolean;
  onToggle: () => void;
  url: string;
  color: string;
}) {
  return (
    <div className="mt-2 flex items-center gap-3 rounded-md border bg-muted py-2 pr-3 pl-2">
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={active ? "Pause" : "Play from this turn"}
        onClick={onToggle}
      >
        {active ? <Pause className="fill-current" /> : <Play className="fill-current" />}
      </Button>
      <div aria-hidden className="flex h-7 min-w-0 flex-1 items-center gap-[2px] overflow-hidden">
        {Array.from({ length: bars }, (_, j) => {
          const at = start + ((end - start) * j) / bars;
          return (
            <i
              key={j}
              className={"min-w-px flex-1 rounded-full " + color}
              style={{
                height: 2 + 26 * Math.sqrt(levels[Math.floor(at / 50)] || 0),
                opacity: active && at > time ? 0.4 : 0.8,
              }}
            />
          );
        })}
      </div>
      <span className="font-mono text-xs text-muted-foreground">{clock(end - start)}</span>
      <Button asChild size="icon-sm" variant="ghost">
        <a href={url} download aria-label="Download the full recording">
          <Download />
        </a>
      </Button>
    </div>
  );
}

export function Transcript({
  turns: saved,
  recording,
  live,
  speaking,
}: {
  turns: Turn[];
  recording?: string | null;
  live?: boolean;
  speaking?: string;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    if (!recording) return;
    const ctx = new AudioContext();
    let cancelled = false;
    fetch(recording)
      .then((r) => r.arrayBuffer())
      .then((b) => ctx.decodeAudioData(b))
      .then((audio) => {
        if (cancelled) return;
        const samples = audio.getChannelData(0);
        const size = Math.ceil(audio.sampleRate / 20);
        const peaks: number[] = [];
        for (let i = 0; i < samples.length; i += size) {
          let peak = 0;
          for (let j = i; j < i + size && j < samples.length; j += 8)
            peak = Math.max(peak, Math.abs(samples[j]));
          peaks.push(peak);
        }
        setDuration(audio.duration * 1000);
        setLevels(peaks);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      void ctx.close();
    };
  }, [recording]);
  useEffect(() => {
    if (live) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [live, saved.length, speaking]);

  const turns = [...saved].sort((a, b) => a.ms - b.ms);
  return (
    <div className="grid gap-8">
      {recording && (
        <audio
          ref={player}
          src={recording}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime * 1000)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
      )}
      {!turns.length && !speaking && (
        <p className="text-muted-foreground">
          {live ? "Waiting for Ana Sofía to speak…" : "Nothing was said in this call."}
        </p>
      )}
      {turns.map((t, i) => {
        const end = turns.slice(i + 1).find((x) => x.speaker !== "tool")?.ms ?? duration;
        const active = playing && time >= t.ms && time < end;
        return (
          <div key={i} className="grid grid-cols-[48px_minmax(0,1fr)] gap-4 sm:gap-8">
            <time className="pt-0.5 font-mono text-sm text-muted-foreground">{clock(t.ms)}</time>
            <div>
              <div className={label}>{speakers[t.speaker] || t.speaker}</div>
              {t.speaker === "tool" ? (
                <ToolCall turn={t} />
              ) : (
                <>
                  <p lang="es" className="mt-1">
                    {t.text}
                  </p>
                  {recording && levels.length > 0 && end > t.ms && (
                    <Wave
                      levels={levels}
                      start={t.ms}
                      end={end}
                      time={time}
                      active={active}
                      url={recording}
                      color={t.speaker === "assistant" ? "bg-[#d9a6f5]" : "bg-foreground"}
                      onToggle={() => {
                        const p = player.current!;
                        if (active) return p.pause();
                        p.currentTime = t.ms / 1000;
                        void p.play();
                      }}
                    />
                  )}
                </>
              )}
            </div>
          </div>
        );
      })}
      {speaking && (
        <div className="grid grid-cols-[48px_minmax(0,1fr)] gap-4 sm:gap-8">
          <span />
          <div>
            <div className={label}>Ana Sofía</div>
            <p lang="es" className="mt-1">
              {speaking}
            </p>
          </div>
        </div>
      )}
      <div ref={bottom} className="scroll-mb-24" />
    </div>
  );
}
