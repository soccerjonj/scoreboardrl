import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { server, client } = vi.hoisted(() => {
  type Row = { id: string; user_id: string; type: string; read: boolean; payload: unknown };
  const server = { rows: [] as Row[], failUpdates: false, push: null as null | ((r: Row) => void), channels: 0 };
  const client = {
    from: () => ({
      select: () => ({ eq: (_: string, id: string) => ({ order: () => ({ limit: async () => ({ data: server.rows.filter((r) => r.user_id === id).map((r) => ({ ...r })), error: null }) }) }) }),
      update: (v: Partial<Row>) => ({
        in: async (_: string, ids: string[]) => {
          if (server.failUpdates) return { error: new Error("offline") };
          server.rows.forEach((r) => { if (ids.includes(r.id)) Object.assign(r, v); });
          return { error: null };
        },
      }),
    }),
    channel: () => {
      const c = {
        on: (_e: string, _f: unknown, cb: (p: { new: Row }) => void) => { server.push = (r) => { server.rows.unshift(r); cb({ new: { ...r } }); }; return c; },
        subscribe: () => { server.channels++; return c; },
      };
      return c;
    },
    removeChannel: () => { server.channels--; },
  };
  return { server, client };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: client }));
const auth = vi.hoisted(() => ({ user: { id: "jon" } as { id: string } | null }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));

import { markReadWhere, useNotifications } from "./useNotifications";

const request = (id: string, sender: string, user_id = "jon") => ({ id, user_id, type: "friend_request", read: false, payload: { sender_id: sender } });

describe("useNotifications", () => {
  beforeEach(() => { server.rows = [request("n1", "kai")]; server.failUpdates = false; auth.user = { id: "jon" }; });

  it("clears the header bell when the page marks something read", async () => {
    const bell = renderHook(() => useNotifications());
    const page = renderHook(() => useNotifications());
    await waitFor(() => expect(bell.result.current.unreadCount).toBe(1));
    expect(server.channels).toBe(1);

    await act(async () => { await page.result.current.markRead("n1"); });
    expect(bell.result.current.unreadCount).toBe(0);
    expect(server.rows[0].read).toBe(true);
  });

  it("clears only the request that was answered", async () => {
    server.rows.push(request("n2", "sam"));
    const bell = renderHook(() => useNotifications());
    await waitFor(() => expect(bell.result.current.unreadCount).toBe(2));
    await act(async () => { await markReadWhere((n) => (n.payload as { sender_id: string }).sender_id === "kai"); });
    expect(bell.result.current.notifications.filter((n) => !n.read).map((n) => n.id)).toEqual(["n2"]);
  });

  it("counts a live notification once", async () => {
    const bell = renderHook(() => useNotifications());
    await waitFor(() => expect(bell.result.current.unreadCount).toBe(1));
    await act(async () => { server.push?.(request("n3", "sam")); });
    expect(bell.result.current.unreadCount).toBe(2);
  });

  it("puts the count back if the server didn't save it", async () => {
    const bell = renderHook(() => useNotifications());
    await waitFor(() => expect(bell.result.current.unreadCount).toBe(1));
    server.failUpdates = true;
    await act(async () => { await bell.result.current.markRead("n1"); });
    expect(bell.result.current.unreadCount).toBe(1);
  });

  it("doesn't carry one account's notifications into the next", async () => {
    const bell = renderHook(() => useNotifications());
    await waitFor(() => expect(bell.result.current.unreadCount).toBe(1));
    auth.user = null;
    bell.rerender();
    expect(bell.result.current.notifications).toHaveLength(0);
    expect(server.channels).toBe(0);
    auth.user = { id: "kai" };
    bell.rerender();
    await waitFor(() => expect(bell.result.current.loading).toBe(false));
    expect(bell.result.current.unreadCount).toBe(0);
  });
});
