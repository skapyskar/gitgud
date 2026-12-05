"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { HudButton } from "../../components/ui";
import {
  fetchMyFams,
  fetchFamDetail,
  FamMembershipRow,
  PendingInvite,
  FamSummary,
  FamMemberDetail,
} from "../famApi";
import FamListPanel from "./FamListPanel";
import PendingInvitesPanel from "./PendingInvitesPanel";
import BrowseFamsPanel from "./BrowseFamsPanel";
import CreateFamModal from "./CreateFamModal";
import FamDetailView from "./FamDetailView";
import FamSummaryCard, { type FamSummaryData } from "./FamSummaryCard";
import FamRankTile from "./FamRankTile";
import ThemeArtwork from "../../components/ThemeArtwork";

export default function FamPageClient({
  currentUserId,
  onNavDash,
  compact = false,
  summary: cachedSummary,
}: {
  currentUserId: string;
  onNavDash: () => void;
  compact?: boolean;
  summary?: FamSummaryData | null;
}) {
  const [memberships, setMemberships] = useState<FamMembershipRow[]>([]);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [selectedFamId, setSelectedFamId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ fam: FamSummary; members: FamMemberDetail[] } | null>(null);
  const [creating, setCreating] = useState(false);
  const [section, setSection] = useState<"My Fams" | "Invites" | "Rankings">("My Fams");
  const [showDetail, setShowDetail] = useState(false);
  const [companionLine, setCompanionLine] = useState("");

  useEffect(() => {
    if (!companionLine) return;
    const timeout = window.setTimeout(() => setCompanionLine(""), 2600);
    return () => window.clearTimeout(timeout);
  }, [companionLine]);

  const loadMine = useCallback(async () => {
    const res = await fetchMyFams();
    setMemberships(res?.memberships ?? []);
    setPendingInvites(res?.pendingInvites ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadMine();
  }, [loadMine]);

  useEffect(() => {
    if (memberships.length > 0 && !selectedFamId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedFamId(memberships[0].fam.id);
    }
  }, [memberships, selectedFamId]);

  const loadDetail = useCallback(async (famId: string) => {
    const res = await fetchFamDetail(famId);
    if (res) setDetail({ fam: res.fam, members: res.members });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (selectedFamId) loadDetail(selectedFamId);
    else setDetail(null);
  }, [selectedFamId, loadDetail]);

  const refreshAll = () => {
    loadMine();
    if (selectedFamId) loadDetail(selectedFamId);
  };

  // Leaving/deleting removes the fam you're currently looking at, so clear
  // the selection instead of re-fetching detail for a fam you're no longer
  // in — that fetch would 403/404 and, since loadDetail only calls setDetail
  // on success, leave the stale detail view visible. Clearing selectedFamId
  // resets detail immediately, then the auto-select effect below picks
  // another fam once the refreshed membership list lands (or leaves the
  // panel empty if none remain).
  const handleDeparted = () => {
    setSelectedFamId(null);
    setShowDetail(false);
    loadMine();
  };

  const summary = cachedSummary && memberships.some(member => member.fam.id === cachedSummary.id) ? cachedSummary : null;
  const ownedCount = memberships.filter((m) => m.role === "OWNER").length;
  const emptyCommunity = compact && memberships.length === 0 && pendingInvites.length === 0 && section === "My Fams";

  return (
    <div
      className={compact ? "relative flex flex-col gap-3 h-full min-h-0" : "min-h-screen relative z-10 px-4 sm:px-9 py-8 flex flex-col gap-5 max-w-5xl mx-auto"}
      style={{ scrollSnapAlign: "start", scrollSnapStop: "always" }}
    >
      <div className="flex items-center gap-3">
        {!compact && <button onClick={onNavDash} className="chip chip-hover r-lg w-9 h-9 grid place-items-center shrink-0" title="Back to dashboard">
          <ArrowLeft className="w-4 h-4" />
        </button>}
        <h1 className={compact ? "mobile-display flex-1" : "font-display text-2xl font-extrabold tracking-tight flex-1"}>Fam</h1>
        {compact ? <button className="mobile-primary min-h-11 px-3 text-sm font-bold" onClick={() => setCreating(true)}>Create Fam</button> :
        <HudButton variant="primary" onClick={() => setCreating(true)}>
          Create Fam
        </HudButton>}
      </div>

      {compact && <div className="mobile-segments grid grid-cols-3">
        {(["My Fams", "Invites", "Rankings"] as const).map(name => <button key={name}
          className={"chip r-md min-h-11 px-1 text-xs font-semibold " + (section === name ? "text-acc" : "")}
          aria-pressed={section === name} onClick={() => { setSection(name); setShowDetail(false); }}>{name}</button>)}
      </div>}
      <section className="field-scene-banner field-fam-scene" data-empty={emptyCommunity || undefined} aria-label="GitGud community">
        <div><strong>{emptyCommunity ? "Progress is better shared." : "Small wins add up."}</strong>
          <small>{emptyCommunity ? "Create a Fam or accept an invite when you’re ready." : "Build momentum with your Fam."}</small></div>
        <ThemeArtwork role="fam-skar" alt="Skar, Scout, Link and Loop together as a Fam" interactive onReaction={setCompanionLine} />
      </section>
      <div className={compact ? "field-fam-content flex-1 min-h-0 overflow-auto overscroll-contain" : ""}>
        {companionLine && <p className="field-fam-reaction" role="status" aria-live="polite">{companionLine}</p>}
        {summary && (!compact || (section === "My Fams" && !showDetail)) &&
          <div className="mb-4"><FamSummaryCard fam={summary} onOpen={() => {
            setSelectedFamId(summary.id);
            setShowDetail(true);
          }} /></div>}
        {summary && compact && section === "Rankings" &&
          <div className="mb-4"><FamRankTile fam={summary} onOpen={() => {
            setSection("My Fams");
            setSelectedFamId(summary.id);
            setShowDetail(true);
          }} /></div>}
        <div className="grid gap-5 lg:grid-cols-2">
          {(!compact || (section === "My Fams" && !showDetail)) &&
            <FamListPanel memberships={memberships} selectedFamId={selectedFamId} onSelect={id => { setSelectedFamId(id); setShowDetail(true); }} />}
          {(!compact || section === "Invites") && <PendingInvitesPanel invites={pendingInvites} onResolved={refreshAll} />}
        </div>
        {detail && (!compact || (section === "My Fams" && showDetail)) && <>
          {compact && <button className="chip r-md min-h-11 px-3 mb-3" onClick={() => setShowDetail(false)}>Back to My Fams</button>}
          <FamDetailView fam={detail.fam} members={detail.members} currentUserId={currentUserId}
            onChanged={refreshAll} onDeparted={handleDeparted} />
        </>}
        {(!compact || section === "Rankings") && <BrowseFamsPanel />}
      </div>

      {creating && (
        <CreateFamModal
          ownedCount={ownedCount}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            refreshAll();
          }}
        />
      )}
    </div>
  );
}
