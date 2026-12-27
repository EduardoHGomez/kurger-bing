"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileText, Home, LogOut, Phone, Users } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Login } from "@/components/login";
import { api, Application } from "@/lib/api";

const Data = createContext<{ apps: Application[]; ready: boolean; reload: () => Promise<void> }>({
  apps: [],
  ready: false,
  reload: async () => {},
});
export const useApplications = () => useContext(Data);

const links = [
  { href: "/", label: "Home", icon: Home },
  { href: "/candidates", label: "Candidates", icon: Users },
  { href: "/applications", label: "Applications", icon: FileText },
  { href: "/call", label: "New call", icon: Phone },
];

export function Workspace({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [auth, setAuth] = useState<boolean | null>(null);
  const [apps, setApps] = useState<Application[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    try {
      setApps(await api("/api/applications"));
      setReady(true);
      setError("");
    } catch (e: any) {
      if (e.message.includes("Sign in")) setAuth(false);
      else setError(e.message);
    }
  }, []);
  useEffect(() => {
    api("/api/auth/me")
      .then(() => setAuth(true))
      .catch(() => setAuth(false));
  }, []);
  useEffect(() => {
    if (auth) void reload();
  }, [auth, reload]);
  // Pick up the result once the assessment of a finished call is ready.
  useEffect(() => {
    if (!auth || !apps.some((a) => a.status === "in_progress")) return;
    const id = setInterval(reload, 3000);
    return () => clearInterval(id);
  }, [auth, apps, reload]);

  if (auth === null) return null;
  if (!auth) return <Login onEnter={() => setAuth(true)} />;
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <Data.Provider value={{ apps, ready, reload }}>
      <SidebarProvider>
        <Sidebar>
          <SidebarHeader className="px-4 py-4 text-lg font-semibold">Grupo Sazón</SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  {links.map(({ href, label, icon: Icon }) => (
                    <SidebarMenuItem key={href}>
                      <SidebarMenuButton asChild isActive={active(href)}>
                        <Link href={href}>
                          <Icon />
                          <span>{label}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={async () => {
                    await api("/api/auth/logout", "POST").catch(() => {});
                    setApps([]);
                    setReady(false);
                    setAuth(false);
                  }}
                >
                  <LogOut />
                  <span>Log out</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset className="min-w-0">
          <div className="p-2 md:hidden">
            <SidebarTrigger />
          </div>
          {error && (
            <p role="alert" className="px-6 pt-4 text-sm text-destructive">
              {error}
            </p>
          )}
          {children}
        </SidebarInset>
      </SidebarProvider>
    </Data.Provider>
  );
}

export function Page({
  title,
  action,
  children,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {action}
      </div>
      {children}
    </main>
  );
}
