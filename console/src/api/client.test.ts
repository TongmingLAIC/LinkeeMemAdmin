import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, currentSession, send, signIn, takeSignOutNotice } from "./client";
import { tokenState } from "../components/common";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); });

describe("session", () => {
  it("stores the session after login and sends it as a bearer token", async () => {
    fetchMock.mockResolvedValueOnce(json({ token: "t-1", user: { username: "admin" } }));
    await signIn("admin", "password-1");
    expect(currentSession()).toEqual({ token: "t-1", user: { username: "admin" } });

    fetchMock.mockResolvedValueOnce(json({ ok: true }));
    await send("POST", "/api/workspaces", { name: "alpha" });
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("/api/workspaces");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer t-1");
    expect(init.body).toBe(JSON.stringify({ name: "alpha" }));
  });

  it("posts to /api/setup when creating the first operator", async () => {
    fetchMock.mockResolvedValueOnce(json({ token: "t-2", user: { username: "root" } }));
    await signIn("root", "password-1", true);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/setup");
  });

  it("shows the server's detail on a failed login", async () => {
    fetchMock.mockResolvedValueOnce(json({ detail: "用户名或密码不正确" }, 401));
    await expect(signIn("admin", "nope")).rejects.toThrow("用户名或密码不正确");
    expect(currentSession()).toBeNull();
  });

  it("signs out with a notice on 401", async () => {
    sessionStorage.setItem("linkee.admin.token", "old");
    sessionStorage.setItem("linkee.admin.user", JSON.stringify({ username: "admin" }));
    fetchMock.mockResolvedValueOnce(json({ detail: "登录已失效" }, 401));
    await expect(api("/api/overview")).rejects.toThrow("登录已失效");
    expect(currentSession()).toBeNull();
    expect(takeSignOutNotice()).toBe("登录已失效，请重新登录");
  });
});

describe("token state", () => {
  const now = 1_800_000_000;
  it("orders revoked, expired, expiring and active", () => {
    expect(tokenState({ exp: now + 10 * 86400, revoked_at: now }, now)).toBe("revoked");
    expect(tokenState({ exp: now - 1, revoked_at: null }, now)).toBe("expired");
    expect(tokenState({ exp: now + 3600, revoked_at: null }, now)).toBe("expiring");
    expect(tokenState({ exp: now + 2 * 86400, revoked_at: null }, now)).toBe("active");
  });
});
