"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { signOut } from "next-auth/react";
import MobileDashboard from "../../../../mobile/Dashboard";
import { useRouter, useSearchParams } from "next/navigation";
import { LayoutDashboard, Swords, Lightbulb, Users } from "lucide-react";
import type { Task, DayLog } from "../../../../prisma/generated/client";
import { useTheme, isWallpaperSkin } from "../../components/theme";
import FlashToastProvider from "./FlashToast";
import CursorFx from "./CursorFx";
import Overview from "./Overview";
import TheGrind from "./TheGrind";
import { levelFromXP } from "@/lib/gamification";
import type { FamSummaryData } from "../../fam/components/FamSummaryCard";
import FamPageClient from "../../fam/components/FamPageClient";
import SyncStatusBadge from "./SyncStatusBadge";
import VoiceAssistantDock from "./VoiceAssistantDock";
import StatsPanel from "./StatsPanel";
import { Modal, ModalTitle } from "../../components/ui";
import { getOfflineSnapshot, hydrateLocalSnapshot } from "@/lib/offline/syncEngine";

const phoneQuery = "(max-width: 767px)";
function subscribeToWidth(listener: () => void) {
  const media = window.matchMedia(phoneQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
function isPhoneWidth() { return window.matchMedia(phoneQuery).matches; }
function isServerPhoneWidth() { return false; }

interface DashboardShellProps {
  user: { id: string; name: string | null; username: string | null; email: string; xp: number; streakDays: number; coins: number };
  dayLogs: DayLog[];
  backlogTasks: Task[];
  weeklyTemplates: Task[];
  dailyTasks: Task[];
  cacheServerProps?: boolean;
  isGitHubLinked: boolean;
  famSummary: FamSummaryData | null;
}

/**
 * Three-page snap-scroll dashboard: Overview (clock, missions, momentum,
 * profile, audio dock) flows into The Grind (habits, brain dump), then Fam.
 */
export default function DashboardShell({ user, dayLogs, backlogTasks, weeklyTemplates, dailyTasks, famSummary, isGitHubLinked, cacheServerProps = true }: DashboardShellProps) {
  const compact = useSyncExternalStore(subscribeToWidth, isPhoneWidth, isServerPhoneWidth);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { skin, customBg } = useTheme();
  const [activePage, setActivePage] = useState<0 | 1 | 2 | 3>(0);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [progress, setProgress] = useState<{ userId: string; xp: number; streakDays: number; dayLogs: DayLog[] } | null>(null);
  const [hydratedDaily, setHydratedDaily] = useState<Task[]>(dailyTasks);
  const [hydratedBacklog, setHydratedBacklog] = useState<Task[]>(backlogTasks);
  const [hydratedWeekly, setHydratedWeekly] = useState<Task[]>(weeklyTemplates);

  useEffect(() => {
    let cancelled = false;
    const update = async () => {
      const snapshot = await getOfflineSnapshot(user.id);
      if (cancelled) return;
      const tasks = snapshot.tasks as unknown as Task[];
      const profile = snapshot.userProfile;
      if (profile?.id === user.id && typeof profile.xp === "number" && typeof profile.streakDays === "number") {
        setProgress({ userId: user.id, xp: profile.xp, streakDays: profile.streakDays,
          dayLogs: snapshot.dayLogs as unknown as DayLog[] });
      }
      setHydratedDaily(tasks.filter(task => task.type === "DAILY" && task.scheduledDate));
      setHydratedWeekly(tasks.filter(task => task.type === "WEEKLY"));
      setHydratedBacklog(tasks.filter(task => task.type === "BACKLOG"));
    };
    const refresh = () => { void update().catch(() => {}); };
    window.addEventListener("gitgud:sync-updated", refresh);
    (async () => {
      try {
        if (cacheServerProps) await hydrateLocalSnapshot(user.id, {
          tasks: [...dailyTasks, ...backlogTasks, ...weeklyTemplates] as unknown as Array<Record<string, unknown>>,
          dayLogs: dayLogs as unknown as Array<Record<string, unknown>>,
          userProfile: user as unknown as Record<string, unknown>,
          famSummary: famSummary as unknown as Record<string, unknown> | null,
        });
        await update();
      } catch {
        // Render current server props when local storage is unavailable.
      }
    })();
    return () => {
      cancelled = true;
      window.removeEventListener("gitgud:sync-updated", refresh);
    };
  }, [user, dailyTasks, backlogTasks, weeklyTemplates, dayLogs, famSummary, cacheServerProps]);

  const dashRef = useRef<HTMLDivElement>(null);
  const grindRef = useRef<HTMLDivElement>(null);
  const dumpRef = useRef<HTMLDivElement>(null);
  const famRef = useRef<HTMLDivElement>(null);
  const auroraRef = useRef<HTMLDivElement>(null);

  const accountProgress = progress?.userId === user.id ? progress : null;
  const xp = accountProgress?.xp ?? user.xp;
  const level = levelFromXP(xp);
  const showAurora = !((skin === "custom" && !!customBg) || isWallpaperSkin(skin));

  const scrollToRef = (ref: React.RefObject<HTMLDivElement | null>) => {
    if (!ref.current) return;
    window.scrollTo({ top: ref.current.getBoundingClientRect().top + window.scrollY - 6, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };

  const handleNav = (target: "dash" | "grind" | "dump" | "fam") => {
    scrollToRef(target === "dash" ? dashRef : target === "grind" ? grindRef : target === "dump" ? dumpRef : famRef);
  };

  // Deep link from the standalone /fam route (e.g. invite links): land here, scroll to
  // the Fam page, then drop the query param so a refresh/back doesn't re-trigger it.
  useEffect(() => {
    if (!compact && searchParams.get("scrollTo") === "fam") {
      const id = requestAnimationFrame(() => scrollToRef(famRef));
      router.replace("/dashboard", { scroll: false });
      return () => cancelAnimationFrame(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Page-level scroll-snap for the duration this dashboard is mounted.
  useEffect(() => {
    if (compact) return;
    const de = document.documentElement;
    const prevSnap = de.style.scrollSnapType;
    const prevBehavior = de.style.scrollBehavior;
    de.style.scrollSnapType = "y proximity";
    de.style.scrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    return () => {
      de.style.scrollSnapType = prevSnap;
      de.style.scrollBehavior = prevBehavior;
    };
  }, [compact]);

  // Aurora parallax + active-page tracking for the mobile nav highlight.
  useEffect(() => {
    if (compact) return;
    const onScroll = () => {
      if (auroraRef.current) auroraRef.current.style.transform = `translateY(${window.scrollY * 0.16}px)`;
      let next: 0 | 1 | 2 | 3 = 0;
      if (famRef.current && window.scrollY > famRef.current.offsetTop - window.innerHeight * 0.35) next = 3;
      else if (dumpRef.current && dumpRef.current.getBoundingClientRect().top <= window.innerHeight * 0.35) next = 2;
      else if (grindRef.current && window.scrollY > grindRef.current.offsetTop - window.innerHeight * 0.55) next = 1;
      setActivePage((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [compact]);

  const mobileNav: Array<{ label: string; icon: typeof Swords; active: boolean; target: "dash" | "grind" | "dump" | "fam" }> = [
    { label: "Overview", icon: LayoutDashboard, active: activePage === 0, target: "dash" },
    { label: "Tasks", icon: Swords, active: activePage === 1, target: "grind" },
    { label: "Dump", icon: Lightbulb, active: activePage === 2, target: "dump" },
    { label: "Fam", icon: Users, active: activePage === 3, target: "fam" },
  ];

  if (compact) return <FlashToastProvider>
    <MobileDashboard key={user.id} native={false} onSignOut={() => void signOut({ callbackUrl: "/" })}
      user={{ ...user, xp, streakDays: accountProgress?.streakDays ?? user.streakDays }}
      dayLogs={accountProgress?.dayLogs ?? dayLogs} dailyTasks={hydratedDaily}
      weeklyTemplates={hydratedWeekly} backlogTasks={hydratedBacklog} isGitHubLinked={false} famSummary={famSummary} />
  </FlashToastProvider>;

  return (
    <FlashToastProvider>
      <main className="relative">
        {showAurora && <div ref={auroraRef} className="aurora" />}
        <div className="noise" />
        <CursorFx />
        <SyncStatusBadge userId={user.id} />
        <VoiceAssistantDock userId={user.id} activeScreen={activePage === 0 ? "overview" : activePage === 1 ? "habits" : activePage === 2 ? "dump" : "fam"} />
        <button className="fixed top-4 left-4 z-30 chip r-md px-4 py-2" onClick={() => setShowAnalysis(true)}>Analysis</button>
        {showAnalysis && <Modal wide onClose={() => setShowAnalysis(false)}>
          <ModalTitle>Analysis</ModalTitle>
          <button className="chip r-md my-2 px-3 py-1" onClick={() => setShowAnalysis(false)}>Close analysis</button>
          <StatsPanel user={{ ...user, xp, streakDays: accountProgress?.streakDays ?? user.streakDays }}
            dayLogs={accountProgress?.dayLogs ?? dayLogs} isGitHubLinked={isGitHubLinked} />
        </Modal>}

        <div ref={dashRef}>
          <Overview
            user={{ name: user.name, username: user.username, email: user.email, xp, streakDays: accountProgress?.streakDays ?? user.streakDays }}
            dayLogs={accountProgress?.dayLogs ?? dayLogs}
            dailyTasks={hydratedDaily}
            weeklyTemplates={hydratedWeekly}
            backlogTasks={hydratedBacklog}
            famSummary={famSummary}
            onNavGrind={() => scrollToRef(grindRef)}
            onNavDump={() => scrollToRef(dumpRef)}
            onNavFam={() => scrollToRef(famRef)}
          />
        </div>

        <div ref={grindRef}>
          <TheGrind
            level={level}
            weeklyTemplates={hydratedWeekly}
            backlogTasks={hydratedBacklog}
            dailyTasks={hydratedDaily}
            onNavDash={() => scrollToRef(dashRef)}
            dumpRef={dumpRef}
          />
        </div>

        <div ref={famRef}>
          <FamPageClient currentUserId={user.id} onNavDash={() => scrollToRef(dashRef)} />
        </div>

        {/* Phone bottom navigation */}
        <nav aria-label="Dashboard sections" className="lg:hidden fixed bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] left-1/2 -translate-x-1/2 z-40 glass r-xl max-w-[24rem] w-[calc(100%-1.5rem)] px-1.5 py-1.5 grid grid-cols-4 gap-1 shadow-[0_12px_40px_rgba(0,0,0,0.4)]">
          {mobileNav.map((tab) => (
            <button
              key={tab.label}
              onClick={() => handleNav(tab.target)}
              aria-current={tab.active ? "location" : undefined}
              className={`flex flex-col items-center gap-0.5 min-w-0 min-h-11 justify-center px-1 py-1.5 r-lg transition-colors ${
                tab.active ? "grad-primary text-white glow-shadow" : "text-ink3 hover:text-ink"
              }`}
            >
              <tab.icon className="w-5 h-5" aria-hidden="true" />
              <span className="text-[10px] font-semibold">{tab.label}</span>
            </button>
          ))}
        </nav>
      </main>
    </FlashToastProvider>
  );
}
