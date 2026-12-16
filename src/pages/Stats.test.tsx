import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { db, resetDb } from "@/test/fakeSupabase";
import { REAL_NIGHT, sessionGame } from "@/test/sessionFixture";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/fakeSupabase")).supabase }));
const user = { id: "me" };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user, loading: false }) }));
const games = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@/lib/fetchGames", () => ({ fetchUserGames: async () => [...games.list] }));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
import Stats from "./Stats";

const earlier = [...Array(12)].map((_, i) => sessionGame({ at: `2026-12-0${1 + (i % 9)}T20:${10 + i}:00Z`, win: true, me: [500, 2, 1, 1, 4], against: 1, mmr: [900, 9] }, i));
const pickToday = async () => {
  render(<MemoryRouter><Stats /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /^Filters/ }));
  fireEvent.click(screen.getByRole("button", { name: "Today" }));
};

beforeEach(() => {
  resetDb();
  db.profiles = [{ user_id: "me", rl_account_name: "soccerjonj" }];
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(REAL_NIGHT[7].played_at).getTime() + 60_000 });
});
afterEach(() => vi.useRealTimers());

it("shows only today's games, with totals and your usual beside them", async () => {
  games.list = [...REAL_NIGHT, ...earlier].sort((a, b) => b.played_at.localeCompare(a.played_at));
  await pickToday();
  expect(screen.getByRole("button", { name: "Show 8 games" })).toBeInTheDocument();
  expect(screen.getByText("2–6")).toBeInTheDocument();
  expect(screen.getByText("34")).toBeInTheDocument(); // shots
  expect(screen.getByText("usual is from 12 earlier games")).toBeInTheDocument();
  expect(screen.getByText("−34")).toBeInTheDocument(); // from 954, before the first game, to 920
  expect(screen.queryByText(/Unlocks after/)).not.toBeInTheDocument();
});

it("says so when there's nothing yet today", async () => {
  games.list = [...earlier].reverse();
  await pickToday();
  expect(screen.getByText("No games today in this playlist yet.")).toBeInTheDocument();
});
