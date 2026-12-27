"use client";
import { createContext, useContext, useEffect, useRef } from "react";
import { LiveCall } from "@/lib/api";

export type LiveMessage =
  | { type: "calls"; calls: LiveCall[] }
  | { type: "speaking"; conversation_id: string; text: string }
  | { type: "saved"; conversation_id: string; application_id: string };
type Listener = (m: LiveMessage) => void;

export const LiveListeners = createContext<Set<Listener>>(new Set());

// Runs the handler for every message, without redrawing the rest of the app.
export function useLive(handler: Listener) {
  const listeners = useContext(LiveListeners);
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const listen: Listener = (m) => latest.current(m);
    listeners.add(listen);
    return () => {
      listeners.delete(listen);
    };
  }, [listeners]);
}

// One socket per tab. It reconnects by itself, and the server then sends the current calls.
export function openLive(onMessage: Listener, onOpen: () => void) {
  let socket: WebSocket;
  let timer: ReturnType<typeof setTimeout>;
  let closed = false;
  const connect = () => {
    socket = new WebSocket(location.origin.replace("http", "ws") + "/voice/live");
    socket.onopen = onOpen;
    socket.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === "calls")
        for (const c of m.calls) c.began = Date.now() - c.seconds * 1000;
      onMessage(m);
    };
    socket.onclose = () => {
      if (closed) return;
      // Also finds out if the session expired.
      timer = setTimeout(() => {
        onOpen();
        connect();
      }, 2000);
    };
  };
  connect();
  return () => {
    closed = true;
    clearTimeout(timer);
    socket.close();
  };
}
