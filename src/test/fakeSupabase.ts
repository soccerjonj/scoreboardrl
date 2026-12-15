/** A tiny in-memory Supabase: enough filtering to run hooks and pages for real. */
type Rec = Record<string, unknown>;
type Result = { data: unknown; error: Error | null };

export const db: Record<string, Rec[]> = {};
export const flags = { offline: false, blockUpdates: false, failInsertInto: "" };
let nextId = 1;

/** Empties the database. Fill in `db` afterwards. */
export function resetDb() {
  for (const k of Object.keys(db)) delete db[k];
  flags.offline = flags.blockUpdates = false;
  flags.failInsertInto = "";
  removedFiles.length = uploadedFiles.length = 0;
}

const get = (r: Rec, path: string) => path.split(".").reduce<unknown>((o, k) => (o as Rec)?.[k], r);

function from(table: string) {
  const filters: Array<(r: Rec) => boolean> = [];
  let op: "select" | "insert" | "update" | "delete" = "select";
  let values: Rec | Rec[] = {};
  let single = false;
  let sort: ((a: Rec, b: Rec) => number) | null = null;
  let max = Infinity;
  let skip = 0;

  const run = (): Result => {
    if (flags.offline) return { data: null, error: new Error("Failed to fetch") };
    const all = (db[table] ??= []);
    const matches = (r: Rec) => filters.every((f) => f(r));
    let rows: Rec[];
    if (op === "insert" && flags.failInsertInto === table) return { data: null, error: new Error("insert refused") };
    if (op === "insert") {
      rows = [values].flat().map((v) => ({ id: `${table}-${nextId++}`, created_at: new Date().toISOString(), ...(table === "tournaments" ? { status: "active", outcome: null, current_round: "round_1" } : {}), ...v }));
      all.push(...rows);
    } else if (op === "select") {
      const withPlayers = (g?: Rec) => g && { ...g, game_players: g.game_players ?? (db.game_players ?? []).filter((p) => p.game_id === g.id) };
      const view = table === "games" ? all.map((g) => withPlayers(g) as Rec)
        : table === "game_players" ? all.map((r) => ({ ...r, games: withPlayers(db.games?.find((g) => g.id === r.game_id)) }))
        : table === "tournament_participants" ? all.map((r) => ({ ...r, tournaments: db.tournaments?.find((t) => t.id === r.tournament_id) })) : all;
      rows = view.filter(matches);
      if (sort) rows = [...rows].sort(sort);
      rows = rows.slice(skip, skip + max);
    } else {
      rows = op === "update" && flags.blockUpdates ? [] : all.filter(matches);
      if (op === "update") rows.forEach((r) => Object.assign(r, values));
      else {
        db[table] = all.filter((r) => !rows.includes(r));
        if (table === "games") db.tournament_games = (db.tournament_games ?? []).filter((l) => !rows.some((r) => r.id === l.game_id));
      }
    }
    return { data: single ? (rows[0] ? { ...rows[0] } : null) : rows.map((r) => ({ ...r })), error: null };
  };

  const q = {
    select: () => q,
    or: () => q,
    order: (c: string, o?: { ascending?: boolean }) => {
      if (sort) return q; // tie-breakers aren't modelled
      c = c.replace(/\((.+)\)$/, ".$1");
      sort = (a, b) => String(get(a, c)).localeCompare(String(get(b, c))) * (o?.ascending === false ? -1 : 1);
      return q;
    },
    ilike: (c: string, v: string) => { filters.push((r) => String(get(r, c) ?? "").toLowerCase() === v.replace(/\\(.)/g, "$1").toLowerCase()); return q; },
    limit: (n: number) => { max = n; return q; },
    range: (from: number, to: number) => { skip = from; max = Math.min(to - from + 1, 1000); return q; },
    neq: (c: string, v: unknown) => { filters.push((r) => get(r, c) !== v); return q; },
    insert: (v: Rec | Rec[]) => { op = "insert"; values = v; return q; },
    update: (v: Rec) => { op = "update"; values = v; return q; },
    delete: () => { op = "delete"; return q; },
    eq: (c: string, v: unknown) => { filters.push((r) => get(r, c) === v); return q; },
    in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(get(r, c))); return q; },
    gte: (c: string, v: string) => { filters.push((r) => String(get(r, c)) >= v); return q; },
    lte: (c: string, v: string) => { filters.push((r) => String(get(r, c)) <= v); return q; },
    single: () => { single = true; return q; },
    maybeSingle: () => { single = true; return q; },
    then: (ok: (x: Result) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
  };
  return q;
}

const channel = () => { const c = { on: () => c, subscribe: () => c }; return c; };
/** Files removed from and added to storage, as "bucket/path". */
export const removedFiles: string[] = [];
export const uploadedFiles: string[] = [];
const storage = {
  from: (bucket: string) => ({
    remove: async (paths: string[]) => { removedFiles.push(...paths.map((p) => `${bucket}/${p}`)); return { data: [], error: null }; },
    upload: async (path: string) => { uploadedFiles.push(`${bucket}/${path}`); return { data: { path }, error: null }; },
    createSignedUrl: async (path: string) => ({ data: { signedUrl: `signed:${path}` }, error: null }),
  }),
};
export const supabase = { from, channel, removeChannel: () => {}, storage };
