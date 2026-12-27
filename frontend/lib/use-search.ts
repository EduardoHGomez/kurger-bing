import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type Match = { id: string };

// Waits for a pause in typing, then asks for the closest applications.
export function useSearch(query: string) {
  const text = query.trim();
  const active = text.length > 1;
  const [found, setFound] = useState<{ text: string; ids: string[]; error: string }>();
  useEffect(() => {
    if (!active) return;
    let current = true;
    const id = setTimeout(async () => {
      try {
        const matches = await api<Match[]>("/voice/search", "POST", { query: text });
        if (current) setFound({ text, ids: matches.map((m) => m.id), error: "" });
      } catch (e) {
        if (current) setFound({ text, ids: [], error: (e as Error).message });
      }
    }, 400);
    return () => {
      current = false;
      clearTimeout(id);
    };
  }, [text, active]);
  return {
    active,
    // The previous results stay on screen while the next ones load.
    ids: active ? found?.ids : undefined,
    error: active ? found?.error : "",
  };
}
