import type { LucideIcon } from "lucide-react";
import { Database, History, KeyRound, LayoutDashboard, PlugZap, Users } from "lucide-react";

export interface NavItem { key: string; label: string; path: string; icon: LucideIcon }
export interface NavGroup { key: string; label?: string; items: NavItem[] }

/** 侧栏：不分组的入口在最前，带标题的分组在后。 */
export const navigation: NavGroup[] = [
  { key: "home", items: [
    { key: "overview", label: "总览", path: "/overview", icon: LayoutDashboard },
    { key: "personal", label: "个人记忆库", path: "/personal", icon: Database },
  ] },
  { key: "teams", label: "团队管理", items: [
    { key: "workspaces", label: "团队", path: "/workspaces", icon: Users },
    { key: "tokens", label: "访问令牌", path: "/tokens", icon: KeyRound },
  ] },
  { key: "system", label: "系统", items: [
    { key: "connection", label: "记忆服务连接", path: "/connection", icon: PlugZap },
    { key: "audit", label: "操作记录", path: "/audit", icon: History },
  ] },
];

export const navItems = navigation.flatMap(group => group.items.map(item => ({ ...item, group: group.label })));

export function findNav(pathname: string) {
  return navItems.find(item => pathname === item.path || pathname.startsWith(`${item.path}/`));
}
