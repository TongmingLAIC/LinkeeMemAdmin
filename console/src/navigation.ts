import type { LucideIcon } from "lucide-react";
import { Database, History, KeyRound, LayoutDashboard, PlugZap, UserSearch, Users } from "lucide-react";
import type { EngineMode } from "./api/types";

export interface NavItem { key: string; label: string; path: string; icon: LucideIcon }
export interface NavGroup { key: string; label?: string; items: NavItem[] }

const OVERVIEW: NavItem = { key: "overview", label: "总览", path: "/overview", icon: LayoutDashboard };
// 个人模式下引擎只有一个库，这一页就是它。团队模式下没有“个人记忆库”：个人记忆是每个团队库里的一层。
const LIBRARY: NavItem = { key: "personal", label: "记忆库", path: "/personal", icon: Database };
const WORKSPACES: NavItem = { key: "workspaces", label: "团队", path: "/workspaces", icon: Users };
const PEOPLE: NavItem = { key: "people", label: "成员记忆", path: "/people", icon: UserSearch };
const TOKENS: NavItem = { key: "tokens", label: "访问令牌", path: "/tokens", icon: KeyRound };
const SYSTEM: NavGroup = { key: "system", label: "系统", items: [
  { key: "connection", label: "记忆服务连接", path: "/connection", icon: PlugZap },
  { key: "audit", label: "操作记录", path: "/audit", icon: History },
] };

/** 侧栏跟着记忆服务的模式走，只放进这个模式下用得上的入口。 */
export function navigationFor(mode: EngineMode | undefined): NavGroup[] {
  if (mode === "personal") return [{ key: "home", items: [OVERVIEW, LIBRARY] }, SYSTEM];
  if (mode === "enterprise") return [{ key: "home", items: [OVERVIEW] }, { key: "teams", label: "团队管理", items: [WORKSPACES, PEOPLE, TOKENS] }, SYSTEM];
  // 还不知道是什么模式（没连上，或者还没填连接）：两组入口都给，免得连“记忆服务连接”都点不到。
  return [
    { key: "home", items: [OVERVIEW, LIBRARY] },
    { key: "teams", label: "团队管理", items: [WORKSPACES, PEOPLE, TOKENS] },
    SYSTEM,
  ];
}

export function navItemsFor(mode?: EngineMode) {
  return navigationFor(mode).flatMap(group => group.items.map(item => ({ ...item, group: group.label })));
}

export const navigation = navigationFor(undefined);
export const navItems = navItemsFor(undefined);

export function findNav(pathname: string, mode?: EngineMode) {
  return navItemsFor(mode).find(item => pathname === item.path || pathname.startsWith(`${item.path}/`));
}
