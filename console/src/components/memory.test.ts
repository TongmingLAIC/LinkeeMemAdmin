import { describe, expect, it, vi } from "vitest";
import { KINDS, kindLabel } from "../api/types";
import { findNav, navItemsFor } from "../navigation";
import { emptyFilters, memoryQuery, type MemoryFilters } from "./MemoryFacets";

describe("navigation follows the engine mode", () => {
  const paths = (mode?: "personal" | "enterprise") => navItemsFor(mode).map(item => item.path);

  it("personal mode has the single library and no teams", () => {
    expect(paths("personal")).toEqual(["/overview", "/personal", "/connection", "/audit"]);
    expect(navItemsFor("personal").find(item => item.path === "/personal")?.label).toBe("记忆库");
  });

  it("team mode has teams and member memories, and no separate library page", () => {
    expect(paths("enterprise")).toEqual(["/overview", "/workspaces", "/people", "/tokens", "/connection", "/audit"]);
  });

  it("an unknown mode keeps both groups so the connection page stays reachable", () => {
    expect(paths(undefined)).toEqual(["/overview", "/personal", "/workspaces", "/people", "/tokens", "/connection", "/audit"]);
  });

  it("breadcrumbs still name a page that the current mode hides", () => {
    expect(findNav("/personal", "enterprise")).toBeUndefined();
    expect(findNav("/workspaces/alpha")?.label).toBe("团队");
    expect(findNav("/personal")?.label).toBe("记忆库");
  });
});

describe("memory list query", () => {
  const params = (filters: MemoryFilters, extra?: Record<string, string | number>) => new URLSearchParams(memoryQuery(filters, extra));

  it("only sends what is set, plus paging and state", () => {
    expect([...params(emptyFilters).keys()]).toEqual(["limit", "state", "sort"]);
    expect(params(emptyFilters).get("limit")).toBe("500");
    expect(params(emptyFilters).get("state")).toBe("active");
  });

  it("turns the time range into a since timestamp", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    const query = params({ ...emptyFilters, range: 7, kind: "fact", layer: "member", q: "  周会 " });
    expect(Number(query.get("since"))).toBe(Math.floor(Date.parse("2026-11-30T12:00:00Z") / 1000) - 7 * 86400);
    expect(query.get("kind")).toBe("fact");
    expect(query.get("layer")).toBe("member");
    expect(query.get("q")).toBe("周会");
    expect(params(emptyFilters).has("since")).toBe(false);
    vi.useRealTimers();
  });

  it("lets a tab pin the layer or the person over the shared filters", () => {
    const query = params({ ...emptyFilters, layer: "member", person: "李四" }, { layer: "team" });
    expect(query.get("layer")).toBe("team");
    expect(query.get("person")).toBe("李四");
    expect(params(emptyFilters, { person: "张三" }).get("person")).toBe("张三");
  });

  it("filters by source device only when one is picked", () => {
    expect(params(emptyFilters).has("device")).toBe(false);
    expect(params({ ...emptyFilters, device: "watch-linlan-01" }).get("device")).toBe("watch-linlan-01");
    expect(params(emptyFilters, { device: "phone-01" }).get("device")).toBe("phone-01");
  });

  it("names the seven kinds", () => {
    expect(KINDS).toHaveLength(7);
    expect(KINDS.map(([key]) => kindLabel(key))).toEqual(["事实", "偏好", "决定", "流程", "总结", "经验", "技能"]);
    expect(kindLabel("something-new")).toBe("something-new");
  });
});
