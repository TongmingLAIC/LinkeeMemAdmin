/** 管理平台 /api 的返回结构。时间都是 Unix 秒。 */

export type Role = "member" | "admin" | "team_bot" | "ingestor";

export interface EngineStatus {
  url: string; hasToken: boolean; ok: boolean; message?: string; grants?: number; revoked?: number;
}

export interface WorkspaceSummary {
  name: string; title: string; created_at: number;
  members: number; clients: number; activeTokens: number; grants: number;
}

export interface AuditEntry { operator: string; action: string; detail: string; created_at: number }

export interface Overview {
  engine: EngineStatus;
  publicKeyPath: string;
  workspaces: WorkspaceSummary[];
  totals: { workspaces: number; members: number; clients: number; activeTokens: number; expiringTokens: number };
  audit: AuditEntry[];
}

export interface Settings { engineUrl: string; hasToken: boolean; tokenHint: string; publicKeyPath: string }

export interface Member { id: number; person: string; display_name: string; role: Role; created_at: number }

export interface Client {
  id: number; name: string; member_id: number; created_at: number; person: string; role: Role; display_name: string;
}

export interface IssuedToken {
  jti: string; client_id: number; workspace: string; person: string; role: Role; client_name: string;
  exp: number; created_at: number; revoked_at: number | null;
}

export interface Grant { reader: string; subject: string; created_at: number }

export interface WorkspaceDetail {
  name: string; title: string; created_at: number;
  members: Member[]; clients: Client[]; tokens: IssuedToken[]; grants: Grant[];
}

/** 记忆服务返回的待评测经验；字段以记忆服务为准，这里只列控制台用到的。 */
export interface Experience { id: string; name?: string; person?: string; status?: string; excerpt?: string }

export interface Created { jti: string; token: string; exp: number }

export type Layer = "team" | "member";

/** 记忆服务管理接口列出的一条记忆。createdAt 是 Unix 秒（可能带小数）。 */
export interface MemoryItem { id: string; kind: string; layer: Layer; person: string; agent: string; status: string; excerpt: string; createdAt: number }

/** 召回结果里的一条。createdAt 是 ISO 时间。 */
export interface RecallHit { id: string; layer: Layer; person: string; kind: string; content: string; createdAt?: string }

export interface RecallColumn { person: string; display_name: string; role: Role; results?: RecallHit[]; error?: string }
