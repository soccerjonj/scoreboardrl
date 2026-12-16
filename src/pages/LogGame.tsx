import { useState, useEffect, useRef } from "react";
import PageSkeleton from "@/components/layout/PageSkeleton";
import AppLayout from "@/components/layout/AppLayout";
import { cn } from "@/lib/utils";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Save, Loader2, AlertTriangle, ClipboardList, Trophy, X as XIcon, Clock } from "lucide-react";
import { relativeDate } from "@/lib/relativeDate";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CarryMeter } from "@/components/game/CarryMeter";
import MatchCard from "@/components/game/MatchCard";
import ScoreboardUploader from "@/components/game/ScoreboardUploader";
import PhotoGuide from "@/components/game/PhotoGuide";
import PlayerStatsEditor from "@/components/game/PlayerStatsEditor";
import { calculateContributionScores } from "@/lib/carryScore";
import { useNotifications } from "@/hooks/useNotifications";
import { useTournamentSession, ROUND_LABELS, TOURNAMENT_TYPE_LABELS } from "@/hooks/useTournamentSession";
import TournamentRoundSheet from "@/components/tournament/TournamentRoundSheet";
import StartTournamentSheet from "@/components/tournament/StartTournamentSheet";
import type { LinkGameResult, RoundKey } from "@/hooks/useTournamentSession";
import type { RoundResult } from "@/components/tournament/BracketTree";
import type { Database } from "@/integrations/supabase/types";
import { STANDARD_MODES } from "@/lib/gameModes";
import { believableRank, parseRank } from "@/lib/parsedRank";
import { lookupProfilesByPlayerNames } from "@/lib/playerLinking";
import { compressImageForStorage } from "@/lib/imageCompress";
import { screenshotsEnabled } from "@/lib/appConfig";
import { uploadScoreboard } from "@/lib/storage";

type GamePlayerRow = Database["public"]["Tables"]["game_players"]["Row"];
type GameRow       = Database["public"]["Tables"]["games"]["Row"];
type GameWithPlayers = GameRow & { game_players: GamePlayerRow[] };

/** Stats similarity check — returns true if two sets of player stats are nearly identical */
function statsAreNearlyIdentical(
  playersA: { name: string; score: number; goals: number; assists: number; saves: number; shots: number }[],
  playersB: { player_name: string; score: number; goals: number; assists: number; saves: number; shots: number }[]
): boolean {
  if (playersA.length !== playersB.length) return false;
  const TOLERANCE = 0.15; // 15% variance allowed per stat per player
  const sortedA = [...playersA].sort((a, b) => a.name.localeCompare(b.name));
  const sortedB = [...playersB].sort((a, b) => a.player_name.localeCompare(b.player_name));
  return sortedA.every((a, i) => {
    const b = sortedB[i];
    const nameSimilar = a.name.toLowerCase() === b.player_name.toLowerCase();
    if (!nameSimilar) return false;
    const check = (va: number, vb: number) => Math.abs(va - vb) <= Math.max(1, Math.round(va * TOLERANCE));
    return check(a.score, b.score) && check(a.goals, b.goals) && check(a.assists, b.assists)
        && check(a.saves, b.saves) && check(a.shots, b.shots);
  });
}

type GameMode = Database["public"]["Enums"]["game_mode"];
type GameType = Database["public"]["Enums"]["game_type"];
type RankTier = Database["public"]["Enums"]["rank_tier"];
type RankDivision = Database["public"]["Enums"]["rank_division"];

const RANK_TIERS: RankTier[] = [
  "unranked",
  "bronze_1", "bronze_2", "bronze_3",
  "silver_1", "silver_2", "silver_3",
  "gold_1", "gold_2", "gold_3",
  "platinum_1", "platinum_2", "platinum_3",
  "diamond_1", "diamond_2", "diamond_3",
  "champion_1", "champion_2", "champion_3",
  "grand_champion_1", "grand_champion_2", "grand_champion_3",
  "supersonic_legend",
];
const RANK_DIVISIONS: RankDivision[] = ["I", "II", "III", "IV"];

const TIER_LABELS: Record<RankTier, string> = {
  unranked: "Unranked",
  bronze_1: "Bronze I", bronze_2: "Bronze II", bronze_3: "Bronze III",
  silver_1: "Silver I", silver_2: "Silver II", silver_3: "Silver III",
  gold_1: "Gold I", gold_2: "Gold II", gold_3: "Gold III",
  platinum_1: "Platinum I", platinum_2: "Platinum II", platinum_3: "Platinum III",
  diamond_1: "Diamond I", diamond_2: "Diamond II", diamond_3: "Diamond III",
  champion_1: "Champion I", champion_2: "Champion II", champion_3: "Champion III",
  grand_champion_1: "Grand Champ I", grand_champion_2: "Grand Champ II", grand_champion_3: "Grand Champ III",
  supersonic_legend: "Supersonic Legend",
};

function formatRank(tier: RankTier, division: RankDivision | null): string {
  const base = TIER_LABELS[tier] ?? tier;
  if (!division || tier === "unranked" || tier === "supersonic_legend") return base;
  return `${base} Div ${division}`;
}

/** Compare two ranks and return whether the player moved up, down, or stayed the same. */
function compareRanks(
  from: { rank_tier: RankTier; rank_division: RankDivision | null },
  to: { rank_tier: RankTier; rank_division: RankDivision | null }
): "up" | "down" | "none" {
  const tierFrom = RANK_TIERS.indexOf(from.rank_tier);
  const tierTo   = RANK_TIERS.indexOf(to.rank_tier);
  if (tierTo > tierFrom) return "up";
  if (tierTo < tierFrom) return "down";
  // Same tier — compare divisions (I=0 … IV=3)
  const divFrom = from.rank_division ? RANK_DIVISIONS.indexOf(from.rank_division) : -1;
  const divTo   = to.rank_division   ? RANK_DIVISIONS.indexOf(to.rank_division)   : -1;
  if (divTo > divFrom) return "up";
  if (divTo < divFrom) return "down";
  return "none";
}

function shiftRank(
  tier: RankTier,
  division: RankDivision | null,
  direction: "up" | "down"
): { rank_tier: RankTier; rank_division: RankDivision | null } {
  const tierIdx = RANK_TIERS.indexOf(tier);

  if (tier === "supersonic_legend") {
    if (direction === "down") return { rank_tier: "grand_champion_3", rank_division: "IV" };
    return { rank_tier: tier, rank_division: null };
  }
  if (tier === "unranked") {
    if (direction === "up") return { rank_tier: "bronze_1", rank_division: "I" };
    return { rank_tier: tier, rank_division: null };
  }

  const divIdx = division ? RANK_DIVISIONS.indexOf(division) : 0;

  if (direction === "up") {
    if (divIdx < RANK_DIVISIONS.length - 1) {
      return { rank_tier: tier, rank_division: RANK_DIVISIONS[divIdx + 1] };
    }
    const nextTier = RANK_TIERS[tierIdx + 1];
    return { rank_tier: nextTier, rank_division: nextTier === "supersonic_legend" ? null : "I" };
  } else {
    if (divIdx > 0) {
      return { rank_tier: tier, rank_division: RANK_DIVISIONS[divIdx - 1] };
    }
    const prevTier = RANK_TIERS[tierIdx - 1];
    return { rank_tier: prevTier, rank_division: prevTier === "unranked" ? null : "IV" };
  }
}

interface PlayerStat {
  name: string;
  team: "blue" | "orange";
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  damage: number;
  is_mvp: boolean;
  mmr?: number | null;
  mmr_change?: number | null;
  rank_tier?: string | null;
  rank_division?: string | null;
}

const MODE_LABELS: Record<string, string> = {
  "1v1": "1v1", "2v2": "2v2", "3v3": "3v3", "4v4": "4v4",
  rumble_3v3: "3v3 Rumble", hoops_2v2: "2v2 Hoops", snowday_3v3: "3v3 Snow Day",
  dropshot_3v3: "3v3 Dropshot", heatseeker_2v2: "2v2 Heatseeker",
};

/** Every game logged in this tournament, grouped by round for the bracket. */
async function loadBracketRounds(tournamentId: string): Promise<RoundResult[]> {
  const { data: links } = await supabase.from("tournament_games").select("*").eq("tournament_id", tournamentId);
  if (!links?.length) return [];
  const { data: games } = await supabase.from("games").select("id, result").in("id", links.map((l) => l.game_id));
  const results = new Map((games ?? []).map((g) => [g.id, g.result as "win" | "loss"]));
  const rounds = new Map<string, RoundResult>();
  links.forEach((l) => {
    const result = results.get(l.game_id);
    if (!result) return;
    const round = rounds.get(l.round) ?? { round: l.round as RoundKey, games: [] };
    round.games.push({ result, game_number: l.game_number });
    rounds.set(l.round, round);
  });
  return [...rounds.values()];
}

const LogGame = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [gameMode, setGameMode] = useState<GameMode>("2v2");
  // true = competitive standard (1v1/2v2/3v3 auto-detected from photo)
  const [isAutoDetect, setIsAutoDetect] = useState(true);
  const [showModePicker, setShowModePicker] = useState(false);
  const [gameType, setGameType] = useState<GameType>("competitive");
  const [result, setResult] = useState<"win" | "loss">("win");
  // played_at — defaults to now, but the user can backdate when they missed
  // logging a game in the moment. Stored as an ISO string.
  const [playedAt, setPlayedAt] = useState<string>(() => new Date().toISOString());
  const [divisionChange, setDivisionChange] = useState<string>("none");
  const [players, setPlayers] = useState<PlayerStat[]>([]);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [rlName, setRlName] = useState<string | null>(null);
  // Which scoreboard row is the signed-in user. Auto-set when the parsed name
  // matches their RL name; otherwise they pick it, so a misread name can't
  // silently drop the game from their stats.
  const [meName, setMeName] = useState<string | null>(null);
  const [notInGame, setNotInGame] = useState(false);
  const [step, setStep] = useState<"upload" | "review" | "done">("upload");
  // Snapshot of what was just saved, for the post-save match card.
  const [saved, setSaved] = useState<{ me: string | null; contribution: number | null; teamSize: number } | null>(null);
  const [currentRank, setCurrentRank] = useState<{ rank_tier: RankTier; rank_division: RankDivision | null } | null>(null);
  // Rank parsed directly from the scoreboard — more accurate than shiftRank inference
  const [parsedNewRank, setParsedNewRank] = useState<{ rank_tier: RankTier; rank_division: RankDivision | null } | null>(null);
  // The badge beside my name, until it has been used to check the rank above.
  const badgeToCheck = useRef<ReturnType<typeof parseRank>>(null);
  const [mmr, setMmr] = useState<number | null>(null);
  const [mmrChange, setMmrChange] = useState<number | null>(null);
  const [conflictGame, setConflictGame] = useState<GameWithPlayers | null>(null);
  const [wasPhotoParsed, setWasPhotoParsed] = useState(false);
  const [showStartTournament, setShowStartTournament] = useState(false);
  const [tournamentLinkResult, setTournamentLinkResult] = useState<LinkGameResult | null>(null);
  const [tournamentBracketRounds, setTournamentBracketRounds] = useState<RoundResult[]>([]);
  const [showRoundSheet, setShowRoundSheet] = useState(false);
  const [loggedGame, setLoggedGame] = useState<{ tournamentId: string; gameId: string; result: "win" | "loss" } | null>(null);
  const [fixingResult, setFixingResult] = useState(false);
  // Set per game, so a ranked match played mid-tournament stays out of the bracket.
  const [notTournamentGame, setNotTournamentGame] = useState(false);
  const photoGameType = useRef<GameType | null>(null);

  const { sendNotification } = useNotifications();
  const {
    activeTournament,
    isActive: isTournamentActive,
    currentRound: tournamentRound,
    tournamentGames,
    linkGame: linkGameToTournament,
    correctResult,
  } = useTournamentSession();

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/auth");
      return;
    }
    if (user) {
      supabase
        .from("profiles")
        .select("rl_account_name")
        .eq("user_id", user.id)
        .single()
        .then(({ data }) => {
          if (data?.rl_account_name) setRlName(data.rl_account_name);
        });
    }
  }, [user, authLoading, navigate]);

  const countsForTournament = isTournamentActive && !notTournamentGame;

  // Keep gameType in sync with tournament state
  useEffect(() => {
    if (countsForTournament) setGameType("tournament");
    else setGameType((t) => (t === "tournament" ? photoGameType.current ?? "competitive" : t));
  }, [countsForTournament]);

  useEffect(() => {
    if (!user || gameType !== "competitive" || !STANDARD_MODES.includes(gameMode as any)) { setCurrentRank(null); return; }
    supabase
      .from("ranks")
      .select("rank_tier, rank_division")
      .eq("user_id", user.id)
      .eq("game_mode", gameMode)
      .eq("game_type", "competitive")
      .single()
      .then(({ data }) => setCurrentRank(data ?? null));
  }, [user, gameMode, gameType]);

  // Seed parsedNewRank from shiftRank when user MANUALLY picks up/down and AI didn't provide one
  useEffect(() => {
    if ((divisionChange === "up" || divisionChange === "down") && !parsedNewRank && currentRank) {
      setParsedNewRank(shiftRank(currentRank.rank_tier, currentRank.rank_division, divisionChange));
    }
    if (divisionChange === "none") {
      setParsedNewRank(null);
    }
  }, [divisionChange, currentRank]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-derive divisionChange by comparing the rank read from the scoreboard against
  // the user's stored rank. This fires when either becomes available (handles async fetch).
  useEffect(() => {
    if (!parsedNewRank || !currentRank) return;
    const badge = badgeToCheck.current;
    badgeToCheck.current = null; // once only: a rank picked by hand is never changed
    const believed = badge ? believableRank(parsedNewRank, badge, currentRank) : parsedNewRank;
    if (believed !== parsedNewRank) { setParsedNewRank(believed); return; }
    setDivisionChange(compareRanks(currentRank, parsedNewRank));
  }, [parsedNewRank?.rank_tier, parsedNewRank?.rank_division, currentRank?.rank_tier, currentRank?.rank_division]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleParsed = (
    data: { game_mode: GameMode; game_type: GameType; players: PlayerStat[]; result?: "win" | "loss"; division_change?: "up" | "down" | "none"; new_rank_tier?: string; new_rank_division?: string },
    file: File
  ) => {
    // Only let Gemini set the game mode when the user chose "Auto" (standard comp).
    // For any pre-selected mode, preserve the user's choice.
    if (isAutoDetect) setGameMode(data.game_mode);
    // A different team size can't be this tournament. Otherwise assume it is,
    // and never let Gemini override game_type.
    const otherMode = !!activeTournament && isAutoDetect && !data.game_mode.endsWith(activeTournament.game_mode); // "rumble_3v3" is still 3v3
    photoGameType.current = data.game_type;
    setNotTournamentGame(otherMode);
    if (!isTournamentActive || otherMode) setGameType(data.game_type);
    setPlayers(data.players.map((p) => ({
      ...p,
      damage: (p as any).damage ?? 0,
      ...(parseRank(p.rank_tier, p.rank_division) ?? { rank_tier: null, rank_division: null }),
    })));
    setImageFile(file);
    setWasPhotoParsed(true);
    // Default played_at to "now" each time a fresh photo is parsed — the user
    // can still backdate via the picker in the review step.
    setPlayedAt(new Date().toISOString());
    setStep("review");

    // The goals decide who won. The photo reader gets those right but sometimes
    // calls the result wrong, so it's only asked when they're level (own goals
    // aren't credited to anyone) or your row isn't there.
    const mine = rlName ? data.players.find((p) => p.name.trim().toLowerCase() === rlName.trim().toLowerCase()) : undefined;
    const lead = mine ? data.players.reduce((sum, p) => sum + (p.team === mine.team ? p.goals : -p.goals), 0) : 0;
    if (lead !== 0) setResult(lead > 0 ? "win" : "loss");
    else if (data.result) setResult(data.result);

    // divisionChange is derived automatically by the compareRanks effect below —
    // reset to "none" here so it updates cleanly once currentRank + parsedNewRank are both ready.
    setDivisionChange("none");

    // Store the rank Gemini read from the "CURRENT TIER" label on the scoreboard.
    // The compareRanks effect will compare this against the stored rank to set divisionChange.
    setParsedNewRank(parseRank(data.new_rank_tier, data.new_rank_division));

    // Extract user's MMR from their player row
    const userPlayer = rlName
      ? data.players.find((p) => p.name.trim().toLowerCase() === rlName.trim().toLowerCase())
      : undefined;
    badgeToCheck.current = parseRank(userPlayer?.rank_tier, userPlayer?.rank_division);
    setMeName(userPlayer?.name ?? null);
    setNotInGame(false);
    if (userPlayer) {
      setMmr(userPlayer.mmr ?? null);
      setMmrChange(userPlayer.mmr_change ?? null);
    }
  };

  const pickMe = (name: string) => {
    setMeName(name);
    setNotInGame(false);
    const me = players.find((p) => p.name === name);
    if (!me) return;
    // The parser judged win/loss against a name it couldn't find, so re-derive it.
    const forGoals = players.filter((p) => p.team === me.team).reduce((s, p) => s + p.goals, 0);
    const againstGoals = players.filter((p) => p.team !== me.team).reduce((s, p) => s + p.goals, 0);
    if (forGoals !== againstGoals) setResult(forGoals > againstGoals ? "win" : "loss");
    setMmr(me.mmr ?? null);
    setMmrChange(me.mmr_change ?? null);
  };

  const fixTournamentResult = async () => {
    if (!loggedGame) return;
    const next = loggedGame.result === "win" ? "loss" : "win";
    setFixingResult(true);
    try {
      const linkResult = await correctResult(loggedGame.tournamentId, loggedGame.gameId, next);
      setTournamentBracketRounds(await loadBracketRounds(loggedGame.tournamentId));
      setTournamentLinkResult(linkResult);
      setLoggedGame({ ...loggedGame, result: next });
    } catch (err) {
      toast({ title: "Couldn't change the result", description: (err as Error).message, variant: "destructive" });
    } finally {
      setFixingResult(false);
    }
  };

  const namedPlayers = players.filter((p) => p.name.trim());
  const effectiveMe = notInGame ? null : (meName ?? rlName);
  const meMatched = !!effectiveMe && players.some((p) => p.name.trim().toLowerCase() === effectiveMe.trim().toLowerCase());
  const needsMePick = namedPlayers.length > 0 && !meMatched && !notInGame;

  const resetForNextGame = () => {
    setPlayers([]);
    setImageFile(null);
    setWasPhotoParsed(false);
    setMeName(null);
    setNotInGame(false);
    setResult("win");
    setDivisionChange("none");
    setParsedNewRank(null);
    setMmr(null);
    setMmrChange(null);
    setConflictGame(null);
    setPlayedAt(new Date().toISOString());
    setSaved(null);
    photoGameType.current = null;
    setNotTournamentGame(false);
    setStep("upload");
    window.scrollTo(0, 0);
  };

  const startManualEntry = () => {
    // Create empty players based on selected mode (auto-detect defaults to 2v2)
    const modeForCount = activeTournament && isAutoDetect ? activeTournament.game_mode : isAutoDetect ? "2v2" : gameMode;
    if (activeTournament && isAutoDetect) setGameMode(activeTournament.game_mode);
    photoGameType.current = null;
    setNotTournamentGame(false);
    const count = modeForCount === "1v1" ? 1 : (modeForCount === "2v2" || modeForCount === "hoops_2v2" || modeForCount === "heatseeker_2v2") ? 2 : (modeForCount === "4v4") ? 4 : 3;
    const emptyPlayers: PlayerStat[] = [];
    for (let i = 0; i < count; i++) {
      emptyPlayers.push({ name: i === 0 && rlName ? rlName : "", team: "blue", score: 0, goals: 0, assists: 0, saves: 0, shots: 0, damage: 0, is_mvp: false });
    }
    for (let i = 0; i < count; i++) {
      emptyPlayers.push({ name: "", team: "orange", score: 0, goals: 0, assists: 0, saves: 0, shots: 0, damage: 0, is_mvp: false });
    }
    setPlayers(emptyPlayers);
    setMeName(null);
    setImageFile(null);
    setWasPhotoParsed(false);
    setNotInGame(false);
    setPlayedAt(new Date().toISOString());
    setStep("review");
  };

  // Keep the photo on screen during review so stats can be checked against it.
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  useEffect(() => {
    if (!imageFile) { setPhotoUrl(null); return; }
    const url = URL.createObjectURL(imageFile);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const handleSave = async (override = false) => {
    if (!user) return;
    if (players.length === 0) {
      toast({ title: "No players", description: "Add player stats first.", variant: "destructive" });
      return;
    }
    if (needsMePick) {
      toast({ title: "Which one is you?", description: "Tap your name above the stats so this game counts for you." });
      return;
    }

    setSaving(true);
    // Set while a game row exists without its players, so a failure can undo it.
    let unfinishedGameId: string | null = null;
    try {
      // ── Duplicate detection ────────────────────────────────────────────────
      // Look for a game with the same mode/type logged by any of our linked
      // players within a 10-minute window of now.
      // Skip this check when the user has explicitly chosen "Use my version".
      const norm = (v: string) => v.trim().toLowerCase();
      const playerNames   = players.map((p) => p.name);
      const linkedProfiles = await lookupProfilesByPlayerNames(playerNames, user.id);

      const nameToUserId = new Map<string, string>();
      linkedProfiles.forEach((p) => {
        if (p.rl_account_name) nameToUserId.set(norm(p.rl_account_name), p.user_id);
      });

      const linkedUserIds = Array.from(nameToUserId.values()).filter((id) => id !== user.id);
      let duplicateCanonicalId: string | null = null;
      // Capture the conflicting game id before we clear state so we can mark it after insert
      const overridingConflictId = override && conflictGame ? conflictGame.id : null;

      if (!override && linkedUserIds.length > 0) {
        // Center the duplicate-detection window on the played_at the user
        // selected (defaults to now). This way a backdated game still finds
        // a teammate's existing log of the same match.
        const center = new Date(playedAt).getTime();
        const windowStart = new Date(center - 10 * 60 * 1000).toISOString();
        const windowEnd   = new Date(center + 10 * 60 * 1000).toISOString();

        const { data: candidateGames } = await supabase
          .from("games")
          .select("id, played_at, game_mode, game_type, result, division_change, screenshot_url, created_at, created_by, game_players (id, user_id, player_name, team, score, goals, assists, saves, shots, is_mvp, contribution_score, submission_status, submitted_by, created_at, game_id)")
          .in("created_by", linkedUserIds)
          .eq("game_mode", gameMode)
          .eq("game_type", gameType)
          .gte("played_at", windowStart)
          .lte("played_at", windowEnd);

        if (candidateGames && candidateGames.length > 0) {
          const existingGame = (candidateGames as GameWithPlayers[]).find((g) =>
            statsAreNearlyIdentical(players, g.game_players ?? [])
          );

          if (existingGame) {
            const isIdentical = statsAreNearlyIdentical(players, existingGame.game_players ?? []);
            const hasConflict = !isIdentical || (existingGame.game_players ?? []).some((ep) => {
              const local = players.find((p) => p.name.toLowerCase() === ep.player_name.toLowerCase());
              if (!local) return false;
              return local.score !== ep.score || local.goals !== ep.goals ||
                     local.assists !== ep.assists || local.saves !== ep.saves || local.shots !== ep.shots;
            });

            if (hasConflict) {
              // Stop and show conflict UI — user must choose which version to keep
              setConflictGame(existingGame as GameWithPlayers);
              setSaving(false);
              return;
            } else {
              // Stats are identical — silently mark this upload as a duplicate
              duplicateCanonicalId = existingGame.id;
            }
          }
        }
      }

      // Must return before any insert/upload, or a duplicate leaves behind an
      // empty games row that still counts toward form/streaks.
      if (duplicateCanonicalId) {
        toast({ title: "Game already logged", description: "A teammate already logged this exact match, so nothing new was saved." });
        navigate("/dashboard");
        return;
      }

      // Upload a compressed screenshot if available. This is only an
      // audit/display copy, so a storage failure (e.g. the bucket hitting the
      // free-tier 1 GB cap) must NOT block logging the game — we just save
      // without it. The kill-switch lets us stop uploads from the dashboard.
      let screenshotUrl: string | null = null;
      if (imageFile && (await screenshotsEnabled())) {
        try {
          const blob = await compressImageForStorage(imageFile);
          const ext = blob.type === "image/jpeg" ? "jpg" : (imageFile.name.split(".").pop() || "jpg");
          screenshotUrl = await uploadScoreboard(user.id, blob, ext);
        } catch (e) {
          console.warn("Screenshot upload skipped (continuing without it):", e);
          toast({
            title: "Saved without screenshot",
            description: "Image storage is busy right now — your stats were still saved.",
          });
        }
      }

      // Create game
      const { data: game, error: gameErr } = await supabase
        .from("games")
        .insert({
          created_by: user.id,
          game_mode: gameMode,
          game_type: gameType,
          result,
          division_change: (gameType === "competitive" && STANDARD_MODES.includes(gameMode as any)) ? divisionChange : null,
          screenshot_url: screenshotUrl,
          logged_via_photo: wasPhotoParsed,
          tournament_type: countsForTournament && activeTournament ? activeTournament.tournament_type : null,
          played_at: playedAt,
        })
        .select()
        .single();

      if (gameErr) throw gameErr;
      unfinishedGameId = game.id;

      // Look up connected users for auto-approval
      const { data: friends } = await supabase
        .from("friend_requests")
        .select("sender_id, receiver_id")
        .eq("status", "accepted")
        .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`);

      // Build a map of friend id → auto-approve (default true for now)
      const friendAutoApprove = new Map<string, boolean>();
      (friends || []).forEach((f: any) => {
        const otherId = f.sender_id === user.id ? f.receiver_id : f.sender_id;
        friendAutoApprove.set(otherId, true);
      });

      const profiles = linkedProfiles;

      const playerNameToUserId = new Map<string, string>();
      profiles.forEach((p) => {
        if (p.rl_account_name) playerNameToUserId.set(norm(p.rl_account_name), p.user_id);
      });

      // Calculate contribution scores before insert
      const contributionMap = calculateContributionScores(
        players.map((p) => ({ name: p.name, team: p.team, score: p.score, goals: p.goals, assists: p.assists, saves: p.saves, shots: p.shots }))
      );

      const isDropshot = gameMode === "dropshot_3v3";
      const ranked = gameType === "competitive" && STANDARD_MODES.includes(gameMode as any);

      // Insert game players
      const gamePlayers = players.map((p) => {
        const isMeRow = !!effectiveMe && norm(p.name) === norm(effectiveMe);
        const otherUserId = playerNameToUserId.get(norm(p.name));
        const matchedUserId = isMeRow
          ? user.id
          : otherUserId && otherUserId !== user.id ? otherUserId : null;
        const isCurrentUser  = matchedUserId === user.id;
        const isFriend       = matchedUserId ? friendAutoApprove.has(matchedUserId) : false;
        const friendApproves = matchedUserId ? (friendAutoApprove.get(matchedUserId) ?? true) : false;

        // For your own row, the large CURRENT TIER text beats the tiny badge: the
        // database sets your rank from this row.
        const rank = isMeRow && ranked && parsedNewRank ? parsedNewRank : p;

        return {
          game_id:            game.id,
          player_name:        p.name,
          team:               p.team,
          score:              p.score,
          goals:              p.goals,
          assists:            p.assists,
          saves:              p.saves,
          shots:              isDropshot ? 0 : p.shots,
          damage:             isDropshot ? p.damage : null,
          is_mvp:             p.is_mvp,
          contribution_score: contributionMap.get(norm(p.name)) ?? 1,
          mmr:                p.mmr ?? null,
          mmr_change:         p.mmr_change ?? null,
          rank_tier:          (rank.rank_tier as RankTier | null) ?? null,
          rank_division:      (rank.rank_division as RankDivision | null) ?? null,
          user_id:            matchedUserId || null,
          submitted_by:       user.id,
          submission_status:  (isCurrentUser || (isFriend && friendApproves)
            ? "approved"
            : matchedUserId ? "pending" : "approved") as "approved" | "pending",
        };
      });

      const { error: playersErr } = await supabase
        .from("game_players")
        .insert(gamePlayers);

      if (playersErr) throw playersErr;
      unfinishedGameId = null;

      // If the user chose "Use my version", mark the old conflicting game as duplicate of ours
      if (overridingConflictId) {
        await supabase
          .from("games")
          .update({ result: "duplicate" })
          .eq("id", overridingConflictId);

        // If the old game was linked to a tournament, re-point the
        // tournament_games row at the new canonical game so the bracket
        // and team stats reflect the corrected version.
        await supabase
          .from("tournament_games")
          .update({ game_id: game.id })
          .eq("game_id", overridingConflictId);

        setConflictGame(null);
      }

      // ── Notify linked teammates that a game was shared with them ──────────
      // Pending users (not auto-approved) need the in-app Accept/Reject UI;
      // approved users get an FYI without the buttons.
      const notifyEntries: Array<{ userId: string; pending: boolean }> = gamePlayers
        .filter((gp) => gp.user_id && gp.user_id !== user.id)
        .map((gp) => ({
          userId: gp.user_id as string,
          pending: gp.submission_status === "pending",
        }));

      const uploaderProfile = linkedProfiles?.find((p) => p.user_id === user.id);
      const uploaderName    = uploaderProfile?.rl_account_name ?? rlName ?? "A teammate";

      await Promise.all(
        notifyEntries.map(({ userId, pending }) =>
          sendNotification(
            userId,
            "game_shared",
            pending ? `${uploaderName} tagged you in a game` : "New game logged",
            pending
              ? `Confirm whether you played in this ${gameMode} ${gameType} game.`
              : `${uploaderName} logged a ${gameMode} ${gameType} game that includes you.`,
            { game_id: game.id, requires_approval: pending }
          )
        )
      );

      // Auto-update profile rank and MMR ONLY for ranked competitive Soccar (1v1/2v2/3v3).
      // Tournaments and extra modes (Rumble/Hoops/etc.) are unranked and must never write
      // to the user's competitive rank row.
      if (gameType === "competitive" && STANDARD_MODES.includes(gameMode as any)) {
        const rankUpdate: { rank_tier?: RankTier; rank_division?: RankDivision | null; mmr?: number | null } = {};

        if (divisionChange === "up" || divisionChange === "down") {
          if (parsedNewRank) {
            // Use the rank Gemini read directly from the scoreboard — handles
            // multi-division jumps (e.g. Platinum III → Diamond I in one game)
            rankUpdate.rank_tier = parsedNewRank.rank_tier;
            rankUpdate.rank_division = parsedNewRank.rank_division;
          } else {
            // Fall back to shifting by one division when no parsed rank available
            // (manual entry or older screenshot without visible CURRENT TIER)
            const { data: storedRank } = await supabase
              .from("ranks")
              .select("rank_tier, rank_division")
              .eq("user_id", user.id)
              .eq("game_mode", gameMode)
              .eq("game_type", "competitive")
              .single();

            if (storedRank) {
              const newRank = shiftRank(storedRank.rank_tier, storedRank.rank_division, divisionChange);
              rankUpdate.rank_tier = newRank.rank_tier;
              rankUpdate.rank_division = newRank.rank_division;
            }
          }
        }

        if (mmr !== null) {
          rankUpdate.mmr = mmr;
        }

        if (Object.keys(rankUpdate).length > 0) {
          await supabase
            .from("ranks")
            .update(rankUpdate)
            .eq("user_id", user.id)
            .eq("game_mode", gameMode)
            .eq("game_type", "competitive");
        }
      }

      // ── Link to active tournament if one is in progress ───────────────────
      if (countsForTournament && activeTournament) {
        try {
          const linkResult = await linkGameToTournament(game.id);

          setTournamentBracketRounds(await loadBracketRounds(activeTournament.id));
          setLoggedGame({ tournamentId: activeTournament.id, gameId: game.id, result });
          setTournamentLinkResult(linkResult);
          setShowRoundSheet(true);
          setSaving(false);
          return; // Don't navigate yet — sheet will handle it
        } catch (err) {
          // The game itself is saved; only the bracket is out of date.
          toast({
            title: "Game saved, but the bracket didn't update",
            description: err instanceof Error ? err.message : "Check your connection and open the tournament again.",
            variant: "destructive",
          });
        }
      }

      const savedTeamSize = gameMode === "1v1" ? 1 : (gameMode === "2v2" || gameMode === "hoops_2v2" || gameMode === "heatseeker_2v2") ? 2 : gameMode === "4v4" ? 4 : 3;
      const savedContrib = effectiveMe
        ? calculateContributionScores(
            players.map(p => ({ name: p.name, team: p.team, score: p.score, goals: p.goals, assists: p.assists, saves: p.saves, shots: p.shots }))
          ).get(norm(effectiveMe)) ?? null
        : null;
      setSaved({ me: effectiveMe, contribution: savedContrib, teamSize: savedTeamSize });
      setStep("done");
      window.scrollTo(0, 0);
    } catch (err: any) {
      // Otherwise every retry leaves another empty game in your record.
      if (unfinishedGameId) await supabase.from("games").delete().eq("id", unfinishedGameId);
      toast({
        title: "Failed to save game",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  if (authLoading) {
    return (
      <AppLayout>
        <PageSkeleton />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="space-y-6">
        {/* Tournament start prompt — active state is handled by global TournamentLiveBanner */}
        {!isTournamentActive && step !== "done" && (
          <button
            onClick={() => setShowStartTournament(true)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-border/40 bg-card hover:bg-card hover:border-primary/30 transition-colors text-left"
          >
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="text-sm text-muted-foreground">Starting a tournament?</span>
            </div>
            <span className="text-xs font-semibold text-primary shrink-0">Start new →</span>
          </button>
        )}

        {step === "upload" && (
          <Card className="border-border/50 bg-card">
            <CardHeader className="pb-3">
              <CardTitle className="font-display text-xl">Upload Scoreboard</CardTitle>
              {isTournamentActive && activeTournament ? (
                <p className="text-xs text-muted-foreground">
                  Tournament · {activeTournament.game_mode} {TOURNAMENT_TYPE_LABELS[activeTournament.tournament_type as keyof typeof TOURNAMENT_TYPE_LABELS]} · {ROUND_LABELS[tournamentRound!]}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Competitive 1v1 · 2v2 · 3v3 — mode detected automatically from photo.
                </p>
              )}
            </CardHeader>
            <CardContent className="space-y-4">

              {/* Non-standard mode badge (shown once a mode is selected) */}
              {!isAutoDetect && !showModePicker && (() => {
                const modeLabel: Record<string, string> = {
                  rumble_3v3: "3v3 Rumble", hoops_2v2: "2v2 Hoops", snowday_3v3: "3v3 Snow Day",
                  dropshot_3v3: "3v3 Dropshot", heatseeker_2v2: "2v2 Heatseeker",
                  "1v1": "1v1", "2v2": "2v2", "3v3": "3v3", "4v4": "4v4",
                };
                return (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-primary/8 border border-primary/20 text-xs">
                    <span className="font-semibold text-foreground">{modeLabel[gameMode] ?? gameMode}</span>
                    <span className="text-muted-foreground">·</span>
                    <span className="text-muted-foreground capitalize">{gameType}</span>
                    <button
                      onClick={() => { setIsAutoDetect(true); setGameType("competitive"); setGameMode("2v2"); }}
                      className="ml-auto text-muted-foreground hover:text-foreground transition-colors"
                      title="Clear"
                    >
                      <XIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })()}

              {/* Mode picker — only shown when "Other mode" is clicked */}
              {showModePicker && (
                <div className="rounded-lg border border-border/50 bg-muted/20 p-3 space-y-3">
                  {/* Competitive extras */}
                  <div className="space-y-1.5">
                    <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">Competitive</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(["rumble_3v3", "hoops_2v2", "snowday_3v3", "dropshot_3v3", "heatseeker_2v2"] as GameMode[]).map((m) => {
                        const labels: Record<string, string> = {
                          rumble_3v3: "3v3 Rumble", hoops_2v2: "2v2 Hoops",
                          snowday_3v3: "3v3 Snow Day", dropshot_3v3: "3v3 Dropshot", heatseeker_2v2: "2v2 Heatseeker",
                        };
                        return (
                          <button
                            key={m}
                            onClick={() => { setIsAutoDetect(false); setGameType("competitive"); setGameMode(m); setShowModePicker(false); }}
                            className="px-2.5 py-1 rounded-full text-xs font-medium border bg-card text-muted-foreground border-border/50 hover:text-foreground hover:border-border transition-colors"
                          >
                            {labels[m]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Casual */}
                  <div className="space-y-1.5">
                    <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">Casual</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(["1v1", "2v2", "3v3", "4v4", "rumble_3v3", "hoops_2v2", "snowday_3v3", "dropshot_3v3", "heatseeker_2v2"] as GameMode[]).map((m) => {
                        const labels: Record<string, string> = {
                          "1v1": "1v1", "2v2": "2v2", "3v3": "3v3", "4v4": "4v4",
                          rumble_3v3: "Rumble", hoops_2v2: "Hoops",
                          snowday_3v3: "Snow Day", dropshot_3v3: "Dropshot", heatseeker_2v2: "Heatseeker",
                        };
                        return (
                          <button
                            key={m}
                            onClick={() => { setIsAutoDetect(false); setGameType("casual"); setGameMode(m); setShowModePicker(false); }}
                            className="px-2.5 py-1 rounded-full text-xs font-medium border bg-card text-muted-foreground border-border/50 hover:text-foreground hover:border-border transition-colors"
                          >
                            {labels[m]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* "Other mode" trigger — shown only when auto-detect is active and picker is closed */}
              {isAutoDetect && !showModePicker && (
                <div className="text-center">
                  <button
                    onClick={() => setShowModePicker(true)}
                    className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors"
                  >
                    Logging a different mode?
                  </button>
                </div>
              )}

              <PhotoGuide />
              <ScoreboardUploader userRlName={rlName} onParsed={handleParsed} onManual={startManualEntry} />

              <div className="mt-4 text-center">
                <Button
                  variant="outline"
                  onClick={startManualEntry}
                  className="gap-2"
                >
                  <ClipboardList className="w-4 h-4" />
                  Enter Manually
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {step === "done" && saved && (
          <MatchCard
            result={result}
            modeLabel={MODE_LABELS[gameMode] ?? gameMode}
            typeLabel={gameType === "competitive" ? "Ranked" : gameType === "casual" ? "Casual" : "Tournament"}
            players={players}
            meName={saved.me}
            mmr={mmr}
            mmrChange={mmrChange}
            contribution={saved.contribution}
            teamSize={saved.teamSize}
            onLogNext={resetForNextGame}
            onDone={() => navigate("/dashboard")}
          />
        )}

        {step === "review" && (
          <>
            {photoUrl && (
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => setPhotoOpen((o) => !o)}
                  className="w-full flex items-center justify-between gap-3 px-4 h-11 text-sm"
                  aria-expanded={photoOpen}
                >
                  <span className="font-medium">Your photo</span>
                  <span className="text-muted-foreground text-xs">{photoOpen ? "Hide" : "Compare with stats"}</span>
                </button>
                <img
                  src={photoUrl}
                  alt="Uploaded scoreboard"
                  onError={() => setPhotoUrl(null)}
                  className={cn("w-full bg-background transition-[max-height] duration-300", photoOpen ? "max-h-[70vh] object-contain" : "max-h-28 object-cover object-top")}
                  onClick={() => setPhotoOpen((o) => !o)}
                />
              </div>
            )}

            {/* Game details — compact redesign:
                ▸ Big WIN/LOSS toggle as the headline action
                ▸ Mode + Type + Played-at as inline editable chips (popovers don't
                  reflow the card layout when opened)
                ▸ Rank update inline section (only when ranked Soccar) */}
            {isTournamentActive && activeTournament && tournamentRound && (
              <label className="flex items-center justify-between gap-3 rounded-xl border border-gold/30 bg-gold/10 px-4 py-3 cursor-pointer">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">Tournament game</span>
                  <span className="block text-xs text-muted-foreground">
                    {countsForTournament
                      ? `Counts as ${ROUND_LABELS[tournamentRound]} of your ${activeTournament.game_mode} run`
                      : "Saved as a normal game. Your bracket won't move."}
                  </span>
                </span>
                <Switch checked={!notTournamentGame} onCheckedChange={(on) => setNotTournamentGame(!on)} aria-label="Counts toward your tournament" />
              </label>
            )}

            <Card className="border-border/50 bg-card">
              <CardContent className="pt-5 pb-4 space-y-4">
                {/* Result toggle */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setResult("win")}
                    className={cn(
                      "py-3 rounded-xl border-2 font-display font-bold text-lg transition-all",
                      result === "win"
                        ? "bg-win/15 border-win text-win"
                        : "bg-card/40 border-border/40 text-muted-foreground hover:border-border/70"
                    )}
                  >
                    WIN
                  </button>
                  <button
                    type="button"
                    onClick={() => setResult("loss")}
                    className={cn(
                      "py-3 rounded-xl border-2 font-display font-bold text-lg transition-all",
                      result === "loss"
                        ? "bg-loss/15 border-loss text-loss"
                        : "bg-card/40 border-border/40 text-muted-foreground hover:border-border/70"
                    )}
                  >
                    LOSS
                  </button>
                </div>

                {/* Inline summary row — Mode · Type · Played-at, each a small popover trigger.
                    Popovers float above the form so opening one never shifts the layout. */}
                <div className="flex items-center gap-1.5 flex-wrap text-xs">
                  {/* Mode chip */}
                  <Select value={gameMode} onValueChange={(v) => setGameMode(v as GameMode)}>
                    <SelectTrigger className="h-8 w-auto px-2.5 text-xs gap-1 rounded-full border-border/50">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1v1">1v1</SelectItem>
                      <SelectItem value="2v2">2v2</SelectItem>
                      <SelectItem value="3v3">3v3</SelectItem>
                      <SelectItem value="4v4">4v4</SelectItem>
                      <SelectSeparator />
                      <SelectItem value="rumble_3v3">3v3 Rumble</SelectItem>
                      <SelectItem value="hoops_2v2">2v2 Hoops</SelectItem>
                      <SelectItem value="snowday_3v3">3v3 Snow Day</SelectItem>
                      <SelectItem value="dropshot_3v3">3v3 Dropshot</SelectItem>
                      <SelectItem value="heatseeker_2v2">2v2 Heatseeker</SelectItem>
                    </SelectContent>
                  </Select>

                  <span className="text-border/60">·</span>

                  {/* Type chip */}
                  <Select value={gameType} onValueChange={(v) => setGameType(v as GameType)} disabled={countsForTournament}>
                    <SelectTrigger className="h-8 w-auto px-2.5 text-xs gap-1 rounded-full border-border/50">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="competitive">Competitive</SelectItem>
                      <SelectItem value="casual">Casual</SelectItem>
                      <SelectItem value="tournament">Tournament</SelectItem>
                    </SelectContent>
                  </Select>

                  <span className="text-border/60">·</span>

                  {/* Played-at chip → popover (no layout shift) */}
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="h-8 px-2.5 rounded-full border border-border/50 bg-background text-xs flex items-center gap-1.5 hover:border-border transition-colors"
                      >
                        <Clock className="w-3 h-3 text-muted-foreground" />
                        {(() => {
                          const diff = Math.abs(Date.now() - new Date(playedAt).getTime());
                          return diff > 5 * 60 * 1000 ? relativeDate(playedAt) : "Just now";
                        })()}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-72 p-3 space-y-2.5">
                      <div>
                        <Label htmlFor="played-at-pop" className="text-2xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <Clock className="w-3 h-3" /> Played at
                        </Label>
                        <Input
                          id="played-at-pop"
                          type="datetime-local"
                          className="mt-1.5"
                          value={(() => {
                            const d = new Date(playedAt);
                            if (Number.isNaN(d.getTime())) return "";
                            const pad = (n: number) => String(n).padStart(2, "0");
                            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
                          })()}
                          max={(() => {
                            const d = new Date();
                            const pad = (n: number) => String(n).padStart(2, "0");
                            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
                          })()}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (!v) { setPlayedAt(new Date().toISOString()); return; }
                            const parsed = new Date(v);
                            if (!Number.isNaN(parsed.getTime())) setPlayedAt(parsed.toISOString());
                          }}
                        />
                      </div>
                      <p className="text-2xs text-muted-foreground/70 leading-snug">
                        Defaults to now. Backdate this if you're catching up on a game from earlier.
                      </p>
                      <button
                        type="button"
                        onClick={() => setPlayedAt(new Date().toISOString())}
                        className="w-full text-2xs uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors py-1 border border-border/30 rounded-md"
                      >
                        Reset to now
                      </button>
                    </PopoverContent>
                  </Popover>
                </div>

                {/* Rank update — only for ranked Soccar */}
                {gameType === "competitive" && STANDARD_MODES.includes(gameMode as any) && (
                  <div className="rounded-xl border border-border/40 bg-card/40 p-3 space-y-3">
                    <Label className="text-2xs uppercase tracking-wider text-muted-foreground">
                      Rank Update
                    </Label>

                    {/* Division change pills */}
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        { value: "none", label: "No change",    color: "border-border/50 text-muted-foreground" },
                        { value: "up",   label: "Up ↑",         color: "border-win/50 text-win" },
                        { value: "down", label: "Down ↓",       color: "border-loss/50 text-loss" },
                      ] as const).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setDivisionChange(opt.value)}
                          className={cn(
                            "py-1.5 rounded-md text-xs font-semibold border transition-all",
                            divisionChange === opt.value
                              ? `${opt.color} bg-card`
                              : "border-border/30 text-muted-foreground/60 hover:border-border/50 hover:text-muted-foreground"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {currentRank && divisionChange === "none" && (
                      <p className="text-2xs text-muted-foreground">
                        Current rank: {formatRank(currentRank.rank_tier, currentRank.rank_division)}
                      </p>
                    )}

                    {/* Resulting rank — only when up/down */}
                    {(divisionChange === "up" || divisionChange === "down") && (
                      <div className="space-y-1.5">
                        <p className="text-2xs text-muted-foreground uppercase tracking-wider">
                          Resulting rank
                          {currentRank && (
                            <span className="normal-case ml-1 text-muted-foreground/60">
                              (was {formatRank(currentRank.rank_tier, currentRank.rank_division)})
                            </span>
                          )}
                        </p>
                        <div className="flex gap-2">
                          <Select
                            value={parsedNewRank?.rank_tier ?? ""}
                            onValueChange={(v) =>
                              setParsedNewRank((prev) => ({
                                rank_tier: v as RankTier,
                                rank_division: v === "unranked" || v === "supersonic_legend" ? null : (prev?.rank_division ?? "I"),
                              }))
                            }
                          >
                            <SelectTrigger className="h-8 text-xs flex-1">
                              <SelectValue placeholder="Tier" />
                            </SelectTrigger>
                            <SelectContent>
                              {RANK_TIERS.filter((t) => t !== "unranked").map((t) => (
                                <SelectItem key={t} value={t} className="text-xs">
                                  {TIER_LABELS[t]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {parsedNewRank?.rank_tier &&
                            parsedNewRank.rank_tier !== "unranked" &&
                            parsedNewRank.rank_tier !== "supersonic_legend" && (
                            <Select
                              value={parsedNewRank?.rank_division ?? "I"}
                              onValueChange={(v) =>
                                setParsedNewRank((prev) =>
                                  prev ? { ...prev, rank_division: v as RankDivision } : null
                                )
                              }
                            >
                              <SelectTrigger className="h-8 text-xs w-20">
                                <SelectValue placeholder="Div" />
                              </SelectTrigger>
                              <SelectContent>
                                {RANK_DIVISIONS.map((d) => (
                                  <SelectItem key={d} value={d} className="text-xs">Div {d}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                        </div>
                      </div>
                    )}

                    {/* MMR inputs — single compact row */}
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/30">
                      <div className="space-y-1">
                        <Label htmlFor="mmr" className="text-2xs uppercase tracking-wider text-muted-foreground">
                          MMR after
                        </Label>
                        <Input
                          id="mmr"
                          type="number"
                          placeholder="847"
                          className="h-8 text-sm"
                          value={mmr ?? ""}
                          onChange={(e) => setMmr(e.target.value === "" ? null : Number(e.target.value))}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="mmrChange" className="text-2xs uppercase tracking-wider text-muted-foreground">
                          ± Change
                        </Label>
                        <Input
                          id="mmrChange"
                          type="number"
                          placeholder="+12"
                          className={cn(
                            "h-8 text-sm",
                            mmrChange !== null && (mmrChange >= 0 ? "text-win" : "text-loss")
                          )}
                          value={mmrChange ?? ""}
                          onChange={(e) => setMmrChange(e.target.value === "" ? null : Number(e.target.value))}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {needsMePick && (
              <Card className="border-gold/50">
                <CardContent className="pt-5 pb-4 space-y-3">
                  <div>
                    <p className="font-semibold">Which one is you?</p>
                    <p className="text-sm text-muted-foreground">
                      {rlName
                        ? <>We couldn't find <span className="text-foreground font-medium">{rlName}</span> on this scoreboard. Tap your row so the game counts toward your stats.</>
                        : "Tap your row so the game counts toward your stats."}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {namedPlayers.map((p) => (
                      <button
                        key={`${p.team}-${p.name}`}
                        type="button"
                        onClick={() => pickMe(p.name)}
                        className={cn(
                          "h-10 px-3.5 rounded-md border text-sm font-medium transition-colors active:scale-[0.97]",
                          p.team === "blue" ? "border-team-blue/40 hover:bg-team-blue/10" : "border-team-orange/40 hover:bg-team-orange/10"
                        )}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setNotInGame(true)}
                    className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    I'm not in this game
                  </button>
                </CardContent>
              </Card>
            )}

            {/* Player stats */}
            <Card className="border-border/50 bg-card">
              <CardHeader>
                <CardTitle className="font-display text-xl">Player Stats</CardTitle>
              </CardHeader>
              <CardContent>
                <PlayerStatsEditor
                  players={players}
                  onChange={setPlayers}
                  userRlName={effectiveMe}
                  showDamage={gameMode === "dropshot_3v3"}
                />

                {/* Contribution score preview */}
                {players.length > 0 && (() => {
                  const contribMap = calculateContributionScores(
                    players.map(p => ({ name: p.name, team: p.team, score: p.score, goals: p.goals, assists: p.assists, saves: p.saves, shots: p.shots }))
                  );
                  const entries = Array.from(contribMap.entries()).filter(([, score]) => score >= 1);
                  if (entries.length === 0) return null;
                  return (
                    <div className="mt-6 pt-4 border-t border-border/40">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Contribution Scores</p>
                      <div className="space-y-2">
                        {entries.map(([name, score]) => (
                          <div key={name} className="flex items-center justify-between">
                            <span className="text-sm font-medium">{name}</span>
                            <CarryMeter score={score} teamSize={gameMode === "1v1" ? 1 : (gameMode === "2v2" || gameMode === "hoops_2v2" || gameMode === "heatseeker_2v2") ? 2 : 3} size="sm" />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </CardContent>
            </Card>

            {/* Conflict resolution UI */}
            {conflictGame && (
              <Card className="border-gold/50 bg-gold/5">
                <CardHeader className="pb-3">
                  <CardTitle className="font-display text-lg flex items-center gap-2 text-gold">
                    <AlertTriangle className="w-5 h-5 shrink-0" />
                    Stats Conflict Detected
                  </CardTitle>
                  <p className="text-sm text-muted-foreground">
                    A teammate already logged this game with different stats. Choose which version to keep.
                  </p>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Comparison table */}
                  <div className="grid grid-cols-2 gap-3">
                    {/* Existing version */}
                    <div className="space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Existing</p>
                      <div className="rounded-md border border-border/50 overflow-hidden">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-border/50 bg-muted/30">
                              <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">Player</th>
                              <th className="px-2 py-1.5 text-right font-medium text-muted-foreground">Sc</th>
                              <th className="px-2 py-1.5 text-right font-medium text-muted-foreground">G</th>
                              <th className="px-2 py-1.5 text-right font-medium text-muted-foreground">A</th>
                              <th className="px-2 py-1.5 text-right font-medium text-muted-foreground">Sv</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(conflictGame.game_players ?? []).map((ep) => (
                              <tr key={ep.id} className="border-b border-border/30 last:border-0">
                                <td className="px-2 py-1.5 font-medium truncate max-w-[70px]">{ep.player_name}</td>
                                <td className="px-2 py-1.5 text-right tabular-nums">{ep.score}</td>
                                <td className="px-2 py-1.5 text-right tabular-nums">{ep.goals}</td>
                                <td className="px-2 py-1.5 text-right tabular-nums">{ep.assists}</td>
                                <td className="px-2 py-1.5 text-right tabular-nums">{ep.saves}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* My version */}
                    <div className="space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Your Version</p>
                      <div className="rounded-md border border-primary/40 overflow-hidden">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-border/50 bg-primary/10">
                              <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">Player</th>
                              <th className="px-2 py-1.5 text-right font-medium text-muted-foreground">Sc</th>
                              <th className="px-2 py-1.5 text-right font-medium text-muted-foreground">G</th>
                              <th className="px-2 py-1.5 text-right font-medium text-muted-foreground">A</th>
                              <th className="px-2 py-1.5 text-right font-medium text-muted-foreground">Sv</th>
                            </tr>
                          </thead>
                          <tbody>
                            {players.map((p) => {
                              // Highlight cells that differ from the existing version
                              const existing = (conflictGame.game_players ?? []).find(
                                (ep) => ep.player_name.toLowerCase() === p.name.toLowerCase()
                              );
                              const diff = (a: number, b: number | undefined) =>
                                b !== undefined && a !== b ? "text-gold font-semibold" : "";
                              return (
                                <tr key={p.name} className="border-b border-border/30 last:border-0">
                                  <td className="px-2 py-1.5 font-medium truncate max-w-[70px]">{p.name}</td>
                                  <td className={`px-2 py-1.5 text-right tabular-nums ${diff(p.score, existing?.score)}`}>{p.score}</td>
                                  <td className={`px-2 py-1.5 text-right tabular-nums ${diff(p.goals, existing?.goals)}`}>{p.goals}</td>
                                  <td className={`px-2 py-1.5 text-right tabular-nums ${diff(p.assists, existing?.assists)}`}>{p.assists}</td>
                                  <td className={`px-2 py-1.5 text-right tabular-nums ${diff(p.saves, existing?.saves)}`}>{p.saves}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>

                  {/* Action buttons */}
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <Button
                      variant="outline"
                      className="w-full border-border/50"
                      onClick={() => {
                        setConflictGame(null);
                        navigate("/dashboard");
                      }}
                    >
                      Keep Existing
                    </Button>
                    <Button
                      variant="hero"
                      className="w-full"
                      disabled={saving}
                      onClick={() => handleSave(true)}
                    >
                      {saving ? (
                        <><Loader2 className="w-4 h-4 animate-spin mr-1" />Saving...</>
                      ) : (
                        "Use My Version"
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Save button — hidden while conflict card is shown. Sticks above
                the tab bar on mobile so it's reachable from anywhere in the form. */}
            {!conflictGame && (
              <div
                className="sticky z-30 -mx-4 px-4 py-3 bg-background border-t border-border md:static md:mx-0 md:px-0 md:py-0 md:border-0 md:bg-transparent"
                style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 4rem)" }}
              >
              <Button
                onClick={() => handleSave()}
                disabled={saving}
                variant="hero"
                size="lg"
                className="w-full gap-2"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    {needsMePick ? "Pick which player is you" : "Save game"}
                  </>
                )}
              </Button>
              </div>
            )}

            <Button
              variant="ghost"
              className="w-full"
              onClick={() => setStep("upload")}
            >
              ← Back to upload
            </Button>
          </>
        )}
      </div>

      <TournamentRoundSheet
        open={showRoundSheet}
        // The game is saved by now, so never leave it behind to be saved twice.
        // Once the run is over, show it: this page would offer to start another.
        onOpenChange={(open) => {
          setShowRoundSheet(open);
          if (open) return;
          resetForNextGame();
          const ended = tournamentLinkResult?.action === "eliminated" || tournamentLinkResult?.action === "champion";
          if (ended && loggedGame) navigate(`/tournaments?focus=${loggedGame.tournamentId}`);
        }}
        linkResult={tournamentLinkResult}
        bracketRounds={tournamentBracketRounds}
        outcome={tournamentLinkResult?.action === "champion" ? "winner" : tournamentLinkResult?.action === "eliminated" ? "eliminated" : null}
        loggedResult={loggedGame?.result}
        onFixResult={fixTournamentResult}
        fixing={fixingResult}
      />
      <StartTournamentSheet open={showStartTournament} onOpenChange={setShowStartTournament} />
    </AppLayout>
  );
};

export default LogGame;
