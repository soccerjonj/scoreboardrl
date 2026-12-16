import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { db, resetDb } from "@/test/fakeSupabase";
import { REAL_NIGHT } from "@/test/sessionFixture";
import { buildTarget } from "@/lib/playerMatch";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/fakeSupabase")).supabase }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
const toBlob = vi.hoisted(() => vi.fn());
vi.mock("html-to-image", () => ({ toBlob }));
import RecapSheet from "./RecapSheet";

const share = vi.fn(async () => {});
const open = () => render(
  <MemoryRouter>
    <RecapSheet gameId={REAL_NIGHT[0].id} onClose={() => {}} games={REAL_NIGHT} subject={buildTarget("me", ["soccerjonj"])} rlName="soccerjonj" />
  </MemoryRouter>
);

beforeEach(() => {
  resetDb();
  db.profiles = [{ user_id: "me", rl_account_name: "soccerjonj" }, { user_id: "antho", rl_account_name: "TwitchAnthoFN" }];
  db.friend_requests = [{ sender_id: "antho", receiver_id: "me", status: "accepted" }];
  toBlob.mockReset().mockResolvedValue(new Blob(["png"]));
  share.mockClear();
  Object.assign(navigator, { canShare: () => true, share });
});

it("shows both tournaments, the ranked games and the friend", async () => {
  open();
  const sheet = within(await screen.findByRole("dialog"));
  expect(sheet.getByText("Session recap")).toBeInTheDocument();
  expect(sheet.getAllByText("One goal from the quarter-finals").length).toBeGreaterThan(0);
  for (const text of ["Out in round 1", "Out in round 2", "942 → 920"]) expect(sheet.getAllByText(text).length).toBeGreaterThan(0);
  for (const text of ["3,789", "474", "Contribution"]) expect(sheet.getAllByText(text).length).toBeGreaterThan(0);
  expect((await sheet.findAllByText("You set each other up for 7 of your 20 goals")).length).toBeGreaterThan(0);
});

it("has the image ready before the tap, so phones allow sharing it", async () => {
  open();
  const button = await screen.findByRole("button", { name: "Share image" });
  expect(share).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(share).toHaveBeenCalledTimes(1);
});

it("offers another go when the image can't be made", async () => {
  toBlob.mockRejectedValueOnce(new Error("no canvas"));
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Try the image again" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Share image" })).toBeEnabled());
});

it("opens a game from its row", async () => {
  open();
  fireEvent.click(await screen.findByRole("button", { name: /^Win 4–3, Round 1, your MVP/ }));
  expect(await screen.findByText("vs your average")).toBeInTheDocument();
});
