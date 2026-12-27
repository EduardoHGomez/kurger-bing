"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileText, Home, LogOut, Phone, Users } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Login } from "@/components/login";
import { api, Application, candidatesOf } from "@/lib/api";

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
  const seen = useRef("");

  const reload = useCallback(async () => {
    try {
      const next = await api<Application[]>("/api/applications");
      // Keep the same list when nothing changed, so an idle refresh redraws nothing.
      const text = JSON.stringify(next);
      if (text !== seen.current) {
        seen.current = text;
        setApps(next);
      }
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
  // Answers, cities and results show up on every screen as calls happen.
  useEffect(() => {
    if (!auth) return;
    const id = setInterval(() => {
      if (!document.hidden) void reload();
    }, 3000);
    return () => clearInterval(id);
  }, [auth, reload]);

  if (auth === null) return null;
  if (!auth) return <Login onEnter={() => setAuth(true)} />;
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const counts: Record<string, number> = {
    "/candidates": candidatesOf(apps).length,
    "/applications": apps.length,
  };
  return (
    <Data.Provider value={{ apps, ready, reload }}>
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton size="lg" asChild>
                  <Link href="/">
                    <span className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary font-semibold text-sidebar-primary-foreground">
                      S
                    </span>
                    <span className="grid flex-1 text-left text-sm leading-tight">
                      <span className="truncate font-medium">Grupo Sazón</span>
                      <span className="truncate text-xs text-muted-foreground">
                        Driver screening
                      </span>
                    </span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>Screening</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {links.map(({ href, label, icon: Icon }) => (
                    <SidebarMenuItem key={href}>
                      <SidebarMenuButton asChild isActive={active(href)} tooltip={label}>
                        <Link href={href}>
                          <Icon />
                          <span>{label}</span>
                        </Link>
                      </SidebarMenuButton>
                      {counts[href] > 0 && <SidebarMenuBadge>{counts[href]}</SidebarMenuBadge>}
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
                  tooltip="Log out"
                  onClick={async () => {
                    await api("/api/auth/logout", "POST").catch(() => {});
                    seen.current = "";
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
          <SidebarRail />
        </Sidebar>
        <SidebarInset className="min-w-0">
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
    <>
      <header className="flex min-h-16 flex-wrap items-center gap-2 border-b px-4 py-2 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
        <h1 className="text-base font-medium">{title}</h1>
        <div className="ml-auto">{action}</div>
      </header>
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 lg:p-6">{children}</div>
    </>
  );
}
