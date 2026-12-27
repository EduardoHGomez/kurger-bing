"use client";
import { useState } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

type Settings = { email: string | null; ready: boolean };

export function Notify() {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<Settings>();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");

  async function show(next: boolean) {
    setOpen(next);
    if (!next) return;
    setError("");
    try {
      const now = await api<Settings>("/api/notifications");
      setSaved(now);
      setEmail(now.email || "");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function save(address: string | null) {
    try {
      setSaved(await api<Settings>("/api/notifications", "PUT", { email: address }));
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Dialog open={open} onOpenChange={show}>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-11">
          <Bell />
          Notify me
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          className="grid gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            void save(email.trim());
          }}
        >
          <DialogHeader>
            <DialogTitle>Email notifications</DialogTitle>
            <DialogDescription>
              Get an email when a call ends and the candidate is qualified or needs your review.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="notify-email">Email</Label>
            <Input
              id="notify-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {saved && !saved.ready && (
              <p className="text-sm text-muted-foreground">
                The email server is not set up yet, so nothing is sent for now.
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            {saved?.email && (
              <Button type="button" variant="outline" onClick={() => save(null)}>
                Turn off
              </Button>
            )}
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
