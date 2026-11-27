/** 管理平台 /api 的返回结构。时间都是 Unix 秒。 */

export type Role = "member" | "admin" | "team_bot" | "ingestor";

export interface EngineStatus {
  url: string; hasToken: boolean; ok: boolean; message?: string; grants?: number; revoked?: number; reconciled?: boolean;
  mode?: "personal" | "enterprise"; profile?: string;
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

/** 记忆服务返回的待评测经验。列表只有摘录，打开详情才有全文。 */
export interface Experience {
  id: string; name?: string; description?: string; person?: string; status?: string; layer?: Layer;
  excerpt?: string; content?: string; scripts?: unknown[]; references?: unknown[]; recordStatus?: string; createdAt?: number;
}

export interface Created { jti: string; token: string; exp: number }

export type Layer = "team" | "member";

/** 记忆服务管理接口列出的一条记忆。createdAt 是 Unix 秒（可能带小数）。 */
export interface MemoryItem {
  id: string; kind: string; layer: Layer; person: string; agent: string; status: string;
  recordStatus?: string; supersedes?: string; excerpt?: string; content?: string; createdAt: number;
  recallCount?: number; lastRecalledAt?: number | string;
}

/** 召回结果里的一条。createdAt / occurredAt 是 ISO 时间。 */
export interface RecallHit {
  id: string; layer: Layer; person: string; kind: string; content: string;
  createdAt?: string; occurredAt?: string; score?: number; matchSource?: string; recallCount?: number;
}

export interface RecallColumn { person: string; display_name: string; role: Role; results?: RecallHit[]; error?: string }
