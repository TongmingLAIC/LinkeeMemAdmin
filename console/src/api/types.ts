/** 管理平台 /api 的返回结构。时间都是 Unix 秒。 */

export type Role = "member" | "admin" | "team_bot" | "ingestor";

/** personal：引擎只有启动时那一个库，大家共用一把令牌。enterprise：引擎按团队分库，接口里一直叫这个名字，页面上写“团队模式”。 */
export type EngineMode = "personal" | "enterprise";

export interface EngineStatus {
  url: string; hasToken: boolean; ok: boolean; message?: string; grants?: number; revoked?: number; reconciled?: boolean;
  mode?: EngineMode; profile?: string; version?: string | null; personalExperiences?: boolean; libraryControls?: boolean; projectControls?: boolean; crossControls?: boolean; recordControls?: boolean; eventControls?: boolean; governanceControls?: boolean;
}

export type RecallInclude = "memory" | "records" | "events" | "evidence";
export interface LibrarySettings {
  workspace: string; settings: { "recall.layer_quota": number; "recall.include"?: RecallInclude[]; "terms.protect"?: boolean; "recall.project_default"?: "current" | "all" }; ignored: string[]; configured?: string[];
}

export interface WorkspaceSummary {
  name: string; title: string; created_at: number;
  members: number; clients: number; activeTokens: number; grants: number;
  /** 这个团队库里的记忆总数；记忆服务上读不到时是 null。 */
  memories?: number | null;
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

/** 登记的接入端。绑定设备时签出的令牌带 device 声明，记忆服务只认令牌里的设备，请求头改不了。 */
export interface Client {
  id: number; name: string; member_id: number; created_at: number; person: string; role: Role; display_name: string;
  device_id: string; device_type: DeviceType | ""; device_name: string; device_platform: string; device_layer: DeviceLayer;
}

/** 来源设备。id 是设备标识，type 是终端形态。老记录和没报设备的调用没有这个字段。 */
export interface DeviceInfo { id: string; type: string; name: string; platform?: string }

export type DeviceType = "phone" | "watch" | "pc" | "tablet" | "speaker" | "car" | "server" | "unknown";
export type DeviceLayer = "member" | "team";

export const DEVICE_TYPES: ReadonlyArray<readonly [DeviceType, string]> = [
  ["phone", "手机"], ["watch", "手表"], ["pc", "电脑"], ["tablet", "平板"],
  ["speaker", "音箱"], ["car", "车机"], ["server", "服务端"], ["unknown", "其他"],
];
export function deviceTypeLabel(type: string | undefined | null) {
  return (DEVICE_TYPES.find(([key]) => key === type) || [type as DeviceType, type || "设备"])[1];
}

/** 记忆服务 /admin/devices 列出的一台接入设备。 */
export interface DeviceItem {
  id: string; type: string; name: string; platform: string; owner: string; layer: DeviceLayer; agents: string[];
  verified: boolean; graphSynced: boolean; memoryCount: number; firstSeenAt: number; lastSeenAt: number;
}
export interface DevicesView { workspace: string; items: DeviceItem[] }

export interface IssuedToken {
  jti: string; client_id: number; cross_client_id?: number; workspace: string; person: string; role: Role; client_name: string;
  device_id?: string; device_type?: string; device_name?: string;
  exp: number; created_at: number; revoked_at: number | null;
}

export interface Grant {
  reader: string; subject: string; created_at: number;
  projects?: string[]; kinds?: string[]; expires_at?: number; reason?: string;
}
export interface Project { title: string; owner: string; members: string[] }
export interface GovernanceProposal {
  id: string; kind: string; layer: string; project: string; person: string; status: string;
  canUndo?: boolean;
  reason: string; detector: string; created_at: number; targets: string[]; support?: number;
  payload?: {
    a?: string; b?: string; winner?: string; assignedTo?: string;
    suggestion?: { winner?: string; reason?: string };
  };
}
export interface ProposalList { items: GovernanceProposal[]; cursor?: string | null }
export interface ConflictDetail extends GovernanceProposal {
  items: { id: string; content: string; person: string; layer: string; project: string; occurredAt: number; origin: string;
    support: number; recallCount: number; evidence?: { source_kind: string; source_ref: string; locator?: string; text?: string }[] }[];
}
export interface LibraryEvent {
  id: string; keys: { kind: string; value: string }[]; start: number; end: number;
  person?: string; project?: string; memberCount?: number; more?: number;
  card?: { title: string; summary: string } | null;
  members?: { id: string; type: string; at: number; text: string }[];
}
export interface EventsList { events: LibraryEvent[]; cursor?: string | null }
export interface LibraryRecord { id: string; person: string; sourceType: string; occurredAt: number; text: string; status: string }
export interface RecordsList { records: LibraryRecord[]; cursor?: string | null }
export interface ShareProposal { id: string; person: string; content: string; reason: string; status: string }
export interface SharesList { shares: ShareProposal[] }
export interface ProjectList { projects: Record<string, Project> }
export interface Term {
  id: string; term: string; aliases: string[]; kind: string; english: string; definition: string; project: string; pack: string;
}

export interface WorkspaceDetail {
  name: string; title: string; created_at: number;
  members: Member[]; clients: Client[]; tokens: IssuedToken[]; grants: Grant[];
}

/** 记忆服务返回的待评测经验。列表只有摘录，打开详情才有全文。 */
export interface Experience {
  id: string; name?: string; description?: string; person?: string; status?: string; layer?: Layer;
  excerpt?: string; content?: string; scripts?: unknown[]; references?: unknown[]; recordStatus?: string; createdAt?: number;
  qualityScore?: number | null; qualityDetail?: Record<string, number>; qualityNotes?: string; draft?: boolean;
  version?: string; changeSummary?: string; canRollback?: boolean; unverified?: string[]; termIssues?: { term: string; found: string }[]; redacted?: number;
  /** 修订关系：这一版替换了哪一版，之后哪一版接着替换了它。 */
  supersedes?: string; replacedBy?: string;
  /** 通过时发布成的团队技能的名字。 */
  skillName?: string;
}

/** 通过一条经验后管理平台的回答。skill 说明有没有同时发布成团队技能；记忆服务的版本较旧时没有这一项。 */
export interface ApproveResult {
  ok: boolean; id?: string; status?: string; layer?: Layer;
  skill?: { published: boolean; name?: string; reason?: string; skipped?: boolean };
}

export interface Created { jti: string; token: string; exp: number }

export type Layer = "team" | "member";

/** 记忆服务管理接口列出的一条记忆。createdAt 是 Unix 秒（可能带小数），occurredAt 是 ISO 时间。 */
export interface MemoryItem {
  id: string; kind: string; layer: Layer; person: string; agent: string; status: string;
  device?: DeviceInfo; pinned?: boolean;
  recordStatus?: string; supersedes?: string; excerpt?: string; content?: string; createdAt: number;
  recallCount?: number; lastRecalledAt?: number | string; occurredAt?: string; updatedAt?: number;
}

/** 点开一条后的全文（/admin/memory）。replacedBy 是后来替代了它的那一条。 */
export interface MemoryDetail extends MemoryItem {
  content: string; scope: string; replacedBy?: string; hasVector?: boolean;
}

/** 召回结果里的一条。createdAt / occurredAt 是 ISO 时间。 */
export interface RecallHit {
  id: string; layer: Layer; person: string; kind: string; content: string; device?: DeviceInfo;
  createdAt?: string; occurredAt?: string; score?: number; matchSource?: string; recallCount?: number;
}

export interface RecallColumn { person: string; display_name: string; role: Role; results?: RecallHit[]; error?: string }

/* ---- 记忆的七个类型 ---- */

export const KINDS: ReadonlyArray<readonly [string, string]> = [
  ["fact", "事实"], ["preference", "偏好"], ["decision", "决定"], ["workflow", "流程"],
  ["summary", "总结"], ["experience", "经验"], ["skill", "技能"],
];
export const KIND_COLOR: Record<string, string> = {
  fact: "blue", preference: "gold", decision: "purple", workflow: "cyan", summary: "geekblue", experience: "volcano", skill: "green",
};
export function kindLabel(kind: string) {
  return (KINDS.find(([key]) => key === kind) || [kind, kind])[1];
}

/* ---- 只读汇总（记忆服务的 /admin，经管理平台转出来） ---- */

export interface PersonCount { person: string; count: number }
export interface DayCount { day: string; count: number }

/** 一个库的记忆统计。 */
export interface MemoryOverview {
  workspace: string;
  memories: {
    total: number; active: number; archived: number;
    byKind: Record<string, number>; byLayer: Record<string, number>; byPerson: PersonCount[]; byDay: DayCount[];
    recalled: { never: number; calls: number }; vectors: { built: number; total: number };
  };
  experiences: { pending: number; approved: number; rejected: number; [key: string]: number };
  devices?: DeviceItem[];
  counts: { devices?: number; shortcuts: number; kbDocuments: number; kbChunks: number | null; tables: number; graphNodes: number; graphEdges: number; skills: number };
}

export interface ShortcutItem { id: string; description: string; scene: string; tags: string[]; createdAt?: number; updatedAt?: number }
export interface ShortcutsView { workspace: string; scope: "team" | "shared"; items: ShortcutItem[] }

export interface KbDocument { path: string; kind: string; size: number; ext: string }
export interface KbView {
  workspace: string; available: boolean; reason: string; provider: string;
  documentCount: number; fileCount?: number; byKind: Record<string, number>; documents: KbDocument[];
  chunks: number | null; indexedDocuments: number | null;
}

export interface DbColumn { name: string; type: string; nullable: boolean; primary: boolean }
export interface DbTable { name: string; columns: DbColumn[]; rows: number | null }
export interface DbView { workspace: string; available: boolean; reason: string; tableCount: number; tables: DbTable[] }

export interface GraphNode { id: string; label: string; type: string; props: Record<string, string> }
export interface GraphEdge { source: string; target: string; relation: string; weight: number; direction: "in" | "out" }
/** 整张图里的一个实体和一条关系：只有画图要用的字段，不带属性。 */
export interface WholeNode { id: string; label: string; type: string }
export interface WholeEdge { source: string; target: string; relation: string; weight: number }
/** view/graph?full=1 才带。实体或关系超过记忆服务的上限时只有连接最多的那些，truncated 为真。 */
export interface WholeGraph { nodes: WholeNode[]; edges: WholeEdge[]; truncated: boolean }
export interface GraphView {
  workspace: string; nodes: number; edges: number; nodeTypes: Record<string, number>; relations: Record<string, number>;
  entities: GraphNode[]; around: { center: GraphNode; nodes: GraphNode[]; edges: GraphEdge[] } | null; missing: string;
  /** 记忆服务的版本较旧时没有这一项，页面就不画全图。 */
  graph?: WholeGraph;
}

export interface SkillItem { name: string; description: string; keywords: string[]; version: string; source: "builtin" | "profile" }
export interface SkillsView { workspace: string; items: SkillItem[] }

export interface DreamView {
  enabled: boolean; configured: boolean; idleSeconds: number; accumulateRounds: number; accumulateMaxChars: number;
  intervalSeconds: number; pendingSessions: number; pendingMaterials: number; lastRunAt: number | null; running: boolean;
}
export interface EvolutionView {
  experiences: string; shortcuts: number; llmConfigured: boolean; modelMode: "configured" | "agent"; lastModelError: string | null;
  capabilities: { skills: boolean; shortcuts: boolean }; accumulateRounds: number; historyThreshold: number; dream: DreamView;
}

/** 跨团队的成员和他自己的个人记忆数。personal 为 null 表示记忆服务上读不到，和 0 条区分开。 */
export interface CrossClient {
  id: number; person: string; name: string; workspaces: string[];
  device_id: string; device_type: string; device_name: string; device_platform: string; device_layer: DeviceLayer;
}
export interface PersonDetails {
  person: string; display_name: string;
  memberships: { workspace: string; title: string; role: Role; display_name: string }[];
  clients: CrossClient[]; tokens: IssuedToken[];
}
export interface Person { workspace: string; workspaceTitle: string; person: string; displayName: string; role: Role; personal: number | null }
