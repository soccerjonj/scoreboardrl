const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ok = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const fail = (message: string) =>
  new Response(JSON.stringify({ error: message }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

// Flat abuse cap, the same for everyone. It sits well above what a person can
// play in a day; it exists so one account can't drain the shared Gemini quota.
const DAILY_PARSE_LIMIT = 100;

// Google retired gemini-2.5-flash on 1 Dec 2026 and quietly sends its traffic to
// 3.5 Flash-Lite. Naming the model means it only changes when we change it: set
// the SCOREBOARD_MODEL secret to try another without redeploying. The second one
// is used when the first is busy; left to itself it thinks for 40 seconds.
const MODELS = [
  { name: Deno.env.get("SCOREBOARD_MODEL") || "gemini-3.5-flash-lite", thinking: "minimal" },
  { name: "gemini-3.6-flash", thinking: "low" },
];
// Change this with the instructions below, so old readings aren't reused.
const PROMPT_VERSION = 2;

// The app shrinks photos to well under this before sending them.
const MAX_IMAGE_CHARS = 7_000_000; // about 5 MB
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];

const TRY_AGAIN = "The photo reader isn't answering right now. Tap Retry parse, or enter the stats yourself.";

/** A usable scoreboard: one to eight named players with sane numbers. */
// deno-lint-ignore no-explicit-any
function isScoreboard(r: any): boolean {
  return typeof r?.game_mode === "string" && Array.isArray(r.players) && r.players.length > 0 && r.players.length <= 8
    // deno-lint-ignore no-explicit-any
    && r.players.every((p: any) =>
      typeof p?.name === "string" && (p.team === "blue" || p.team === "orange")
      && ["score", "goals", "assists", "saves", "shots"].every((k) => p[k] == null || Number(p[k]) >= 0));
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) {
      console.error("GEMINI_API_KEY is not configured");
      return fail(TRY_AGAIN);
    }

    let body: { image_base64?: string; user_rl_name?: string; mime_type?: string };
    try {
      body = await req.json();
    } catch {
      return fail("Invalid request body");
    }

    const { image_base64 } = body;
    if (typeof image_base64 !== "string" || !image_base64) return fail("No image provided");
    if (image_base64.length > MAX_IMAGE_CHARS) return fail("That photo is too big. Try a screenshot or a smaller photo.");
    const mime_type = IMAGE_TYPES.includes(body.mime_type ?? "") ? body.mime_type! : "image/jpeg";
    // The name goes into the instructions below, so keep it to what a name can be.
    const user_rl_name = typeof body.user_rl_name === "string"
      // deno-lint-ignore no-control-regex
      ? body.user_rl_name.replace(/[\u0000-\u001f"`\\]/g, "").trim().slice(0, 32)
      : "";

    // ── Admin client (service role) — used for rate-limit, daily cap and cache ──────
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    let admin: any = null;
    if (SUPABASE_URL && SERVICE_ROLE_KEY) {
      const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
      admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    }

    // Identify the caller. The public anon key is a valid JWT too, so the
    // platform check alone would let signed-out scripts past the limits below.
    let userId: string | null = null;
    const authHeader = req.headers.get("authorization");
    const jwt = authHeader?.replace("Bearer ", "");
    if (admin && jwt) {
      const { data: { user } } = await admin.auth.getUser(jwt);
      userId = user?.id ?? null;
    }
    if (!admin || !userId) {
      return fail("Please sign in again to read a scoreboard photo.");
    }

    // ── Per-user rate limit ─────────────────────────────────────────────────────
    // Stops one person (or a script) from hammering the shared Gemini key and
    // 429-ing everyone else during a spike. The daily cap is separate.
    const { data: rl, error: rlError } = await admin.rpc("check_parse_rate", {
      p_user_id: userId,
      p_limit: 12,
      p_window_seconds: 60,
    });
    if (rlError || !rl) {
      console.error("Rate check failed:", rlError?.message);
      return fail(TRY_AGAIN);
    }
    if (rl.allowed === false) {
      return ok({
        error: "rate_limited",
        message: "You're parsing too fast — wait a few seconds and tap Retry parse.",
      });
    }

    // ── Cross-session parse cache ────────────────────────────────────────────────
    // Identical image + player name → return the previously parsed result for
    // free (no Gemini call, no daily-cap burn). Keyed on a hash of both because the
    // win/loss result depends on user_rl_name.
    let imageHash: string | null = null;
    if (admin) {
      try {
        imageHash = await sha256Hex(`${image_base64}|${user_rl_name}|${MODELS[0].name}|${PROMPT_VERSION}`);
        const { data: cached } = await admin
          .from("parse_cache")
          .select("result")
          .eq("image_hash", imageHash)
          .maybeSingle();
        if (cached?.result) return ok(cached.result);
      } catch {
        // Cache is best-effort; fall through to a live parse.
      }
    }

    // ── Daily cap ────────────────────────────────────────────────────────────────
    // parse_usage.month is a plain date column keyed with user_id. Keying it by
    // the current UTC day gives a daily counter without a migration.
    const { data: usage, error: usageError } = await admin.rpc("increment_parse_count", {
      p_user_id: userId,
      p_month: new Date().toISOString().slice(0, 10),
      p_quota: DAILY_PARSE_LIMIT,
    });
    if (usageError || !usage) {
      console.error("Daily count failed:", usageError?.message);
      return fail(TRY_AGAIN);
    }
    if (!usage.allowed) {
      return ok({
        error: "daily_limit",
        message: `That's ${DAILY_PARSE_LIMIT} photos today, which is the daily limit. It resets at midnight UTC. You can still enter games manually.`,
      });
    }

    const prompt = `You are a Rocket League scoreboard parser. Extract all player stats AND match metadata from this screenshot.

RULES:
1. Strip club tags in [brackets] from player names entirely.
2. A team's colour is the colour of its player rows (or its name, when that is BLUE or ORANGE). The winners are listed first, so either colour can be on top. Rows of players who left turn dark; that team is the other colour. Never assume the top team is blue.
3. Each row: Name, Score, Goals, Assists, Saves, Shots. Read whatever number is in the last column as "shots". Set "damage" to null always.
   MVP has a star/crown icon.
4. Count players per team to determine game_mode: 1→"1v1", 2→"2v2", 3→"3v3", 4→"4v4".
5. game_type is "competitive" if ANY rank/MMR/division info appears at the bottom. Otherwise "casual".
6. ${user_rl_name ? `result: "win" if "${user_rl_name}"'s team has more goals, "loss" otherwise. If that player isn't on the scoreboard, judge for the blue team.` : 'Set result to "win" or "loss" based on whether the blue team has more goals.'}
7. division_change: Always return "none". Division changes are computed server-side by comparing new_rank_tier against the stored rank.
8. MMR: two numbers left of each player avatar — [mmr_change] [mmr]. Set to null if not visible.
9. new_rank_tier + new_rank_division: Read the CURRENT TIER shown at the bottom of the screen AFTER the match (e.g. "CURRENT TIER: PLATINUM III"). This is the rank the player IS NOW at. Use the same mapping as rule 10. Set both to null if not visible.
   IMPORTANT: This is the RESULTING rank after this game, not the rank before. A player can skip multiple divisions in one game.
10. Per-player rank_tier + rank_division: Each player row has a small rank badge/icon. Read it for every player and map it using:
   - Bronze 1→"bronze_1", Bronze 2→"bronze_2", Bronze 3→"bronze_3"
   - Silver 1→"silver_1", Silver 2→"silver_2", Silver 3→"silver_3"
   - Gold 1→"gold_1", Gold 2→"gold_2", Gold 3→"gold_3"
   - Platinum 1→"platinum_1", Platinum 2→"platinum_2", Platinum 3→"platinum_3"
   - Diamond 1→"diamond_1", Diamond 2→"diamond_2", Diamond 3→"diamond_3"
   - Champion 1→"champion_1", Champion 2→"champion_2", Champion 3→"champion_3"
   - Grand Champion 1→"grand_champion_1", Grand Champion 2→"grand_champion_2", Grand Champion 3→"grand_champion_3"
   - Supersonic Legend→"supersonic_legend" (rank_division: null)
   Set rank_division to I, II, III, or IV from the badge. Set both to null if the badge is unreadable.

Return ONLY valid JSON with no extra text or markdown:
{
  "game_mode": "2v2",
  "game_type": "competitive",
  "result": "win",
  "division_change": "none",
  "new_rank_tier": "diamond_1",
  "new_rank_division": "I",
  "players": [
    {"name":"PlayerName","team":"blue","score":450,"goals":2,"assists":1,"saves":3,"shots":5,"is_mvp":true,"mmr":847,"mmr_change":12,"rank_tier":"diamond_1","rank_division":"I"}
  ]
}`;

    const geminiBody = {
      contents: [{
        parts: [
          { text: prompt },
          { inline_data: { mime_type, data: image_base64 } },
        ],
      }],
      generationConfig: {
        // These are THINKING models — their internal reasoning tokens
        // count against maxOutputTokens. At 4096 a busy 3v3/4v4 board with
        // per-player rank + MMR could exhaust the budget mid-thought and return
        // truncated/empty JSON (finishReason: MAX_TOKENS), which surfaced to
        // users as "failed to parse". 8192 leaves ample room for thinking + the
        // full JSON payload.
        maxOutputTokens: 8192,
        temperature: 0,
        // Force structured JSON so we never have to strip markdown fences and
        // JSON.parse can't choke on stray prose.
        responseMimeType: "application/json",
      },
    };

    let response: Response | null = null;
    let lastStatus = 0;

    // Google's models are often too busy for a few seconds (503), so keep
    // asking for up to 40 seconds: the main one twice, then take turns with the
    // backup. Google's own error text stays in the logs.
    const giveUpAt = Date.now() + 40_000;
    const refused = new Set<string>();
    for (let attempt = 0; !response; attempt++) {
      const { name: model, thinking } = MODELS[attempt > 0 && attempt % 2 === 0 ? 1 : 0];
      if (refused.size === new Set(MODELS.map((m) => m.name)).size) break;
      if (refused.has(model)) continue;

      let res: Response | null = null;
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          // In a header, not the URL: URLs end up in error messages and logs.
          headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
          body: JSON.stringify({
            ...geminiBody,
            generationConfig: { ...geminiBody.generationConfig, thinkingConfig: { thinkingLevel: thinking } },
          }),
          signal: AbortSignal.timeout(25_000),
        });
      } catch (e) {
        console.error(`${model} attempt ${attempt + 1}: ${e instanceof Error ? e.name : "network error"}`);
      }
      if (res?.ok) {
        response = res;
        break;
      }
      lastStatus = res?.status ?? 0;
      if (res) console.error(`${model} attempt ${attempt + 1}: ${res.status} ${(await res.text()).slice(0, 300)}`);
      if (res && res.status !== 429 && res.status < 500) {
        refused.add(model); // retired or rejected: asking again won't help
        continue;
      }

      // Respect Retry-After (seconds) when present, else back off. Jitter stops
      // many failures retrying on the same tick.
      const retryAfter = Number(res?.headers.get("retry-after"));
      const waitMs = (retryAfter > 0 ? Math.min(retryAfter * 1000, 8000) : Math.min(800 * 2 ** attempt, 6000)) + Math.floor(Math.random() * 400);
      if (Date.now() + waitMs > giveUpAt) break;
      await new Promise((r) => setTimeout(r, waitMs));
    }

    if (!response) {
      return fail(lastStatus === 429
        ? "Lots of photos are being read right now. Wait a moment and tap Retry parse."
        : TRY_AGAIN);
    }

    const aiResult = await response.json();
    const candidate = aiResult.candidates?.[0];
    const finishReason = candidate?.finishReason;
    // The model may return a "thought" part before the actual response part
    const parts: { text?: string; thought?: boolean }[] = candidate?.content?.parts ?? [];
    const responsePart = parts.find((p) => !p.thought && typeof p.text === "string");
    const content = responsePart?.text;
    if (!content) {
      console.error("Gemini empty content. finishReason:", finishReason, "full:", JSON.stringify(aiResult).slice(0, 800));
      // MAX_TOKENS means the model ran out of budget mid-response — almost
      // always recoverable on a retry, so tell the user that explicitly.
      if (finishReason === "MAX_TOKENS") {
        return fail("That scoreboard was too detailed to read in one pass — tap Retry parse.");
      }
      return fail(TRY_AGAIN);
    }

    // Strip markdown code fences if present
    const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
    const jsonStr = jsonMatch ? jsonMatch[1].trim() : content.trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      console.error("Reply wasn't JSON:", jsonStr.slice(0, 300));
      return fail("Could not parse scoreboard. Please try again or enter stats manually.");
    }

    // Don't show or remember a reply that isn't a scoreboard, or the same photo
    // would keep failing from the cache.
    if (!isScoreboard(parsed)) {
      console.error("Reply wasn't a scoreboard:", jsonStr.slice(0, 300));
      return fail("Couldn't find a scoreboard in that photo. Try a clearer one, or enter the stats yourself.");
    }

    // Remember this result so an identical re-upload (any user/device) is free.
    if (admin && imageHash) {
      admin
        .from("parse_cache")
        .upsert({ image_hash: imageHash, result: parsed })
        .then(() => {}, () => {});
    }

    return ok(parsed);
  } catch (e) {
    console.error("Unhandled error:", e);
    return fail(TRY_AGAIN);
  }
});
