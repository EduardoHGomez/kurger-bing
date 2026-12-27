"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

type Session = {
  pc: RTCPeerConnection;
  mic: MediaStream;
  ctx?: AudioContext;
  rec?: MediaRecorder;
  chunks: Blob[];
  cid?: string;
};
export type CallStatus = "idle" | "connecting" | "live" | "closing";

// Browser side of a call. Audio goes straight to OpenAI, tools run in the agent.
export function useCall(onFinished: () => void) {
  const [status, setStatus] = useState<CallStatus>("idle");
  const [error, setError] = useState("");
  const [cid, setCid] = useState("");
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState("");
  const session = useRef<Session | null>(null);
  const sound = useRef<HTMLAudioElement>(null);

  function release(s: Session) {
    s.mic.getTracks().forEach((t) => t.stop());
    s.pc.close();
    void s.ctx?.close();
  }
  useEffect(
    () => () => {
      const s = session.current;
      if (!s) return;
      session.current = null;
      release(s);
      // Leaving the page hangs up, so the agent does not keep listening.
      if (s.cid) void fetch("/voice/sessions/" + s.cid, { method: "DELETE", keepalive: true });
    },
    [],
  );

  async function end() {
    const s = session.current;
    if (!s) return;
    session.current = null;
    setStatus("closing");
    if (s.rec?.state === "recording")
      await new Promise<void>((resolve) => {
        s.rec!.onstop = () => resolve();
        s.rec!.stop();
      });
    // Send silence and keep the call open until the agent has the last words.
    s.mic.getTracks().forEach((t) => (t.enabled = false));
    if (sound.current) sound.current.muted = true;
    try {
      if (s.cid) {
        await api("/voice/sessions/" + s.cid, "DELETE");
        if (s.chunks.length) {
          const data = new FormData();
          data.append("file", new Blob(s.chunks, { type: "audio/webm" }), "call.webm");
          await api("/api/conversations/" + s.cid + "/audio", "POST", data);
        }
        onFinished();
      } else setStatus("idle");
    } catch (e: any) {
      setError(e.message);
      setStatus("idle");
    } finally {
      release(s);
      if (sound.current) sound.current.muted = false;
    }
  }

  async function start(opts: {
    application: () => Promise<string>;
    model: string;
    record: boolean;
  }) {
    setError("");
    setSpeaking("");
    setMuted(false);
    setStatus("connecting");
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      const pc = new RTCPeerConnection();
      const s: Session = { pc, mic, chunks: [] };
      session.current = s;
      pc.addTrack(mic.getAudioTracks()[0], mic);
      if (opts.record) {
        s.ctx = new AudioContext();
        await s.ctx.resume();
      }
      pc.ontrack = (e) => {
        const remote = new MediaStream([e.track]);
        sound.current!.srcObject = remote;
        sound.current!.play().catch(() => setError("Allow audio playback in your browser."));
        if (!s.ctx) return;
        const mix = s.ctx.createMediaStreamDestination();
        for (const stream of [mic, remote]) s.ctx.createMediaStreamSource(stream).connect(mix);
        s.rec = new MediaRecorder(mix.stream, {
          mimeType: "audio/webm",
          audioBitsPerSecond: 64000,
        });
        s.rec.ondataavailable = (event) => {
          if (event.data.size) s.chunks.push(event.data);
        };
        s.rec.start(1000);
      };
      const events = pc.createDataChannel("oai-events");
      events.onopen = () => {
        if (opts.model.startsWith("gpt-realtime"))
          events.send(JSON.stringify({ type: "response.create" }));
      };
      events.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === "error") setError(msg.error?.message || "Voice session error");
        if (
          msg.type === "session.output_transcript.delta" ||
          msg.type === "response.output_audio_transcript.delta"
        )
          setSpeaking((x) => x + msg.delta);
        if (
          msg.type === "session.input_transcript.delta" ||
          msg.type === "input_audio_buffer.speech_started" ||
          msg.type === "response.output_audio_transcript.done"
        )
          setSpeaking("");
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed") {
          setError("Connection lost");
          void end();
        }
      };
      await pc.setLocalDescription(await pc.createOffer());
      const answer = await api("/voice/sessions", "POST", {
        application_id: await opts.application(),
        model: opts.model,
        sdp: pc.localDescription!.sdp,
      });
      s.cid = answer.conversation_id;
      setCid(answer.conversation_id);
      await pc.setRemoteDescription({ type: "answer", sdp: answer.sdp });
      setStatus("live");
    } catch (e: any) {
      const s = session.current;
      if (s) {
        session.current = null;
        release(s);
        if (s.cid) await api("/voice/sessions/" + s.cid, "DELETE").catch(() => {});
      }
      setError(e.name === "NotAllowedError" ? "Allow microphone access to call." : e.message);
      setStatus("idle");
    }
  }
  // Ana Sofía can hang up too. The agent knows when, so ask it while the call is open.
  const hangUp = useRef(end);
  hangUp.current = end;
  useEffect(() => {
    if (status !== "live" || !cid) return;
    const id = setInterval(async () => {
      const now = await api<{ on_call: boolean }>("/voice/sessions/" + cid).catch(() => null);
      if (now && !now.on_call) void hangUp.current();
    }, 1000);
    return () => clearInterval(id);
  }, [status, cid]);
  function toggleMute() {
    const track = session.current?.mic.getAudioTracks()[0];
    if (!track) return;
    track.enabled = muted;
    setMuted(!muted);
  }
  return { status, error, cid, muted, speaking, sound, start, end, toggleMute };
}
