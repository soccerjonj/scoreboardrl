import { beforeEach, expect, it, vi } from "vitest";
import { db, resetDb } from "@/test/fakeSupabase";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/fakeSupabase")).supabase }));
import { lookupProfilesByPlayerNames } from "./playerLinking";

const who = async (...names: string[]) => (await lookupProfilesByPlayerNames(names, "me")).map((p) => p.user_id).sort();

beforeEach(() => {
  resetDb();
  db.profiles = [
    { user_id: "copycat", rl_account_name: "Kai" },
    { user_id: "copycat2", rl_account_name: "Jon" },
    { user_id: "me", rl_account_name: "jon" },
    { user_id: "kai", rl_account_name: "KAI" },
    { user_id: "solo", rl_account_name: "Solo" },
  ];
  db.friend_requests = [{ sender_id: "kai", receiver_id: "me", status: "accepted" }];
});

it("picks you and your friends over accounts copying the name", async () => {
  expect(await who("Jon", " kai ")).toEqual(["kai", "me"]);
});

it("links someone you don't know only when the name is theirs alone", async () => {
  expect(await who("solo", "nobody", "")).toEqual(["solo"]);
  db.friend_requests = [];
  expect(await who("Kai")).toEqual([]);
});

it("recognises a friend whose name was read one letter off", async () => {
  db.profiles.push({ user_id: "antho", rl_account_name: "TwitchAnthoFN" });
  expect(await who("TwitchAnthofFN")).toEqual([]);
  db.friend_requests.push({ sender_id: "me", receiver_id: "antho", status: "accepted" });
  expect(await lookupProfilesByPlayerNames(["TwitchAnthofFN"], "me")).toEqual([{ user_id: "antho", rl_account_name: "TwitchAnthofFN", account_name: "TwitchAnthoFN" }]);
  // Not when they're already in the game under their real name, and not for short names.
  expect(await who("TwitchAnthofFN", "TwitchAnthoFN")).toEqual(["antho"]);
  expect(await who("Kaj")).toEqual([]);
});
