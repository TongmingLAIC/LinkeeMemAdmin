/**
 * 管理平台 REST 客户端。
 *
 * 开发时请求经 Vite 代理转到管理平台；生产时控制台由管理平台在 /console/ 下提供，
 * 接口与页面同源。登录拿到的会话令牌放在 sessionStorage，关闭标签页即失效。
 */
const TOKEN_KEY = "linkee.admin.token";
const USER_KEY = "linkee.admin.user";
const NOTICE_KEY = "linkee.admin.notice";

export interface Operator { username: string; kind?: "operator" }
/** 成员登录后的身份：只能看自己的记忆视图，不能进管理接口。 */
export interface MemberUser { kind: "member"; username: string; workspace: string; displayName: string; role: string }
export type User = Operator | MemberUser;
export interface Session { token: string; user: User }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function read(key: string): string | null {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

export function currentSession(): Session | null {
  const token = read(TOKEN_KEY), user = read(USER_KEY);
  if (!token || !user) return null;
  try { return { token, user: JSON.parse(user) as User }; } catch { return null; }
}

const listeners = new Set<() => void>();
export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function store(session: Session | null) {
  try {
    if (session) { sessionStorage.setItem(TOKEN_KEY, session.token); sessionStorage.setItem(USER_KEY, JSON.stringify(session.user)); }
    else { sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(USER_KEY); }
  } catch { /* 存储不可用时，会话只维持到刷新为止。 */ }
  listeners.forEach(listener => listener());
}

/** 上次会话为什么结束，登录页显示一次。 */
export function takeSignOutNotice(): string | null {
  try { const notice = sessionStorage.getItem(NOTICE_KEY); sessionStorage.removeItem(NOTICE_KEY); return notice; } catch { return null; }
}

function endSession(notice?: string) {
  try { if (notice) sessionStorage.setItem(NOTICE_KEY, notice); } catch { /* 尽力而为 */ }
  store(null);
}

export async function signOut() {
  const session = currentSession();
  store(null);
  if (session) {
    // 服务端会话也删掉；失败不影响本地退出。
    const path = session.user.kind === "member" ? "/api/member/logout" : "/api/logout";
    await fetch(path, { method: "POST", headers: { Authorization: `Bearer ${session.token}` } }).catch(() => undefined);
  }
}

function detail(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && typeof (body as { detail?: unknown }).detail === "string") return (body as { detail: string }).detail;
  return fallback;
}

async function post<T>(path: string, payload: unknown): Promise<T> {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, detail(body, "请求失败，请稍后再试"));
  return body as T;
}

/** 平台是否还没有管理员账号。 */
export async function needsSetup(): Promise<boolean> {
  const response = await fetch("/api/status");
  if (!response.ok) throw new ApiError(response.status, "连不上管理平台");
  return ((await response.json()) as { needsSetup: boolean }).needsSetup;
}

export async function signIn(username: string, password: string, setup = false): Promise<Operator> {
  const { token, user } = await post<Session>(setup ? "/api/setup" : "/api/login", { username, password });
  store({ token, user });
  return user as Operator;
}

/** 成员登录：团队标识 + 人员标识 + 管理员设置的登录密码。 */
export async function signInMember(workspace: string, person: string, password: string): Promise<MemberUser> {
  const { token, user } = await post<Session>("/api/member/login", { workspace, person, password });
  store({ token, user });
  return user as MemberUser;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = currentSession();
  if (!session) throw new ApiError(401, "请先登录");
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}`, ...(init.headers ?? {}) },
  });
  if (response.status === 401) {
    if (currentSession()?.token === session.token) endSession("登录已失效，请重新登录");
    throw new ApiError(401, "登录已失效，请重新登录");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, detail(body, `请求失败（${response.status}）`));
  return body as T;
}

/** 带 JSON 请求体的写操作。 */
export function send<T = { ok: boolean }>(method: "POST" | "PUT" | "DELETE", path: string, payload?: unknown): Promise<T> {
  return api<T>(path, { method, body: payload === undefined ? undefined : JSON.stringify(payload) });
}
