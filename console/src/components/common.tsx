import { useSyncExternalStore, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Tag } from "antd";
import { motion } from "motion/react";
import { api, currentSession, subscribeSession, type Session } from "../api/client";
import type { IssuedToken, Role } from "../api/types";

/* ---- 会话 ---- */

/** 当前登录的会话；登录、退出时重新渲染。 */
export function useSession(): Session | null {
  const token = useSyncExternalStore(subscribeSession, () => currentSession()?.token ?? null);
  return token ? currentSession() : null;
}

/** 读取一个管理平台接口，缓存按登录账号区分。 */
export function useAdmin<T>(key: string, path: string, options: { retry?: boolean; enabled?: boolean; refetchInterval?: number } = {}) {
  const account = useSession()?.user.username;
  const { enabled = true, ...rest } = options;
  return useQuery({ queryKey: [account, key, path], enabled: !!account && enabled, queryFn: () => api<T>(path), ...rest });
}

/* ---- 时间（接口返回 Unix 秒） ---- */

export const formatTime = (seconds?: number | null) => seconds ? new Date(seconds * 1000).toLocaleString("zh-CN", { hour12: false }) : "—";
export function relativeTime(seconds?: number | null): string {
  if (!seconds) return "—";
  const diff = Math.round(Date.now() / 1000 - seconds);
  if (diff < 0) return untilTime(seconds);
  if (diff < 60) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`;
  return formatTime(seconds);
}
export function untilTime(seconds: number): string {
  const left = Math.round(seconds - Date.now() / 1000);
  if (left <= 0) return "已到期";
  if (left < 3600) return `${Math.max(1, Math.floor(left / 60))} 分钟后`;
  if (left < 86400) return `${Math.floor(left / 3600)} 小时后`;
  return `${Math.floor(left / 86400)} 天后`;
}

/* ---- 角色与令牌状态 ---- */

export const roleInfo: Record<Role, { label: string; hint: string; color: string }> = {
  member: { label: "成员", hint: "读团队记忆和自己的个人记忆，写入记到自己名下", color: "blue" },
  admin: { label: "团队管理员", hint: "查看该团队里的全部记忆", color: "geekblue" },
  team_bot: { label: "只读团队智能体", hint: "只读团队记忆", color: "cyan" },
  ingestor: { label: "只采集", hint: "只写入，不能召回", color: "purple" },
};
export const roleOptions = (Object.keys(roleInfo) as Role[]).map(value => ({ value, label: roleInfo[value].label, hint: roleInfo[value].hint }));

export function RoleTag({ role }: { role: Role }) {
  const info = roleInfo[role] ?? { label: role, color: "default" };
  return <Tag color={info.color} bordered={false}>{info.label}</Tag>;
}

export type TokenState = "active" | "expiring" | "expired" | "revoked";
const DAY = 86400;
export function tokenState(token: Pick<IssuedToken, "exp" | "revoked_at">, now = Date.now() / 1000): TokenState {
  if (token.revoked_at) return "revoked";
  if (token.exp <= now) return "expired";
  if (token.exp - now < DAY) return "expiring";
  return "active";
}
export const tokenStateTags: Record<TokenState, { label: string; color: string }> = {
  active: { label: "有效", color: "success" }, expiring: { label: "24 小时内到期", color: "warning" },
  expired: { label: "已过期", color: "default" }, revoked: { label: "已吊销", color: "default" },
};
export function TokenStateTag({ token }: { token: Pick<IssuedToken, "exp" | "revoked_at"> }) {
  const tag = tokenStateTags[tokenState(token)];
  return <Tag color={tag.color} bordered={false}>{tag.label}</Tag>;
}

/* ---- 展示 ---- */

/** 状态胶囊；正常时圆点有呼吸动画。 */
export function Health({ ok, label, title }: { ok: boolean | undefined; label?: string; title?: string }) {
  const state = ok === undefined ? "off" : ok ? "ok" : "down";
  const text = label ?? (state === "ok" ? "已连通" : state === "down" ? "未连通" : "检测中");
  return <span className={`health health-${state}`} title={title}><i aria-hidden="true" />{text}</span>;
}

export function Mono({ children }: { children: ReactNode }) {
  return <span className="mono">{children}</span>;
}

export function PageHeader({ title, description, extra }: { title: ReactNode; description?: ReactNode; extra?: ReactNode }) {
  return <div className="page-header">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {extra && <div className="page-header-extra">{extra}</div>}
  </div>;
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  return <Alert type="error" showIcon message={error instanceof Error ? error.message : "加载失败"}
    action={onRetry && <Button size="small" onClick={onRetry}>重试</Button>} />;
}

export interface Stat { label: string; value: ReactNode; hint?: ReactNode; gradient?: boolean; alert?: boolean }

export function StatRow({ stats, loading }: { stats: Stat[]; loading?: boolean }) {
  return <div className="stat-row">{stats.map((stat, index) => <motion.div key={stat.label} className={`stat ${stat.alert ? "is-alert" : ""}`}
    initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.04 * index }}>
    <span>{stat.label}</span><strong className={stat.gradient ? "gradient-text" : undefined}>{loading ? "—" : stat.value}</strong>{stat.hint && <small>{stat.hint}</small>}
  </motion.div>)}</div>;
}

/** 页面外壳，进入时轻微上浮淡入。 */
export function Page({ children }: { children: ReactNode }) {
  return <motion.div className="page" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>{children}</motion.div>;
}

export const errorText = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;
