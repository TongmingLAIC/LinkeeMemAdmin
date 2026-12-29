/** 管理平台 /api 的返回结构。时间都是 Unix 秒。 */

export type Role = "member" | "admin" | "team_bot" | "ingestor";

/** personal：引擎只有启动时那一个库，大家共用一把令牌。enterprise：引擎按团队分库，接口里一直叫这个名字，页面上写“团队模式”。 */
export type EngineMode = "personal" | "enterprise";

export interface EngineStatus {
  url: string; hasToken: boolean; ok: boolean; message?: string; grants?: number; revoked?: number; reconciled?: boolean;
  mode?: EngineMode; profile?: string; version?: string | null; personalExperiences?: boolean; libraryControls?: boolean; projectControls?: boolean; crossControls?: boolean; recordControls?: boolean; eventControls?: boolean; governanceControls?: boolean; materialControls?: boolean;
}

export type RecallInclude = "memory" | "records" | "events" | "evidence";
export interface LibrarySettings {
  workspace: string; settings: { "recall.layer_quota": number; "recall.include"?: RecallInclude[]; "terms.protect"?: boolean; "recall.project_default"?: "current" | "all"; "materials.review"?: boolean; "graph.extract"?: boolean; "graph.extract.minConfidence"?: number; "graph.extract.maxPerSegment"?: number; "graph.relations"?: string[] }; ignored: string[]; configured?: string[];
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

export interface Member { id: number; person: string; display_name: string; role: Role; created_at: number; has_password?: number | boolean }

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

/** 团队里的小组。成员所在小组写进令牌的 groups 声明，团队记忆的 audience.groups 按小组名指定受众。 */
export interface MemberGroup { workspace: string; name: string; members: string[]; created_at?: number }

export interface WorkspaceDetail {
  name: string; title: string; created_at: number;
  members: Member[]; clients: Client[]; tokens: IssuedToken[]; grants: Grant[]; groups: MemberGroup[];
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
export interface GraphEdge { source: string; target: string; relation: string; weight: number; direction: "in" | "out"; memoryId?: string; extracted?: boolean; graphSource?: string; quoteLocator?: string }
/** 一份文档的分块和正文，编辑文档前先取。 */
export interface KbDocumentDetail {
  workspace: string; source: string; text: string; layer: string; person: string; project: string; updatedAt: number;
  chunks: { id: string; ordinal: number; text: string; createdAt: number }[];
}
/** 一张数据表的行；每行带 _rowid，编辑和删除用它定位。 */
export interface DbRowsView {
  table: string; columns: string[]; rows: (Record<string, unknown> & { _rowid: number })[]; truncated: boolean;
}
/** 管理端资料写操作的审计（上传、编辑、删除、撤销）。 */
export interface MaterialAuditEntry {
  id: number; at: string; operator: string; action: string; target: string; detail: string;
  undone?: boolean; undoOf?: number | null; hasSnapshot?: boolean; undoable?: boolean;
}
export interface MaterialAuditView { workspace: string; items: MaterialAuditEntry[] }
/** 一份文档的变更历史（/admin/kb/versions）。undoable 的版本可以按审计编号撤销或恢复。 */
export interface KbVersion {
  id: number; at: string; operator: string; action: string; undone: boolean; undoOf: number | null;
  chars: number | null; preview: string; undoable: boolean;
}
export interface KbVersionsView { workspace: string; source: string; versions: KbVersion[] }
/** 回收站里的一条：被删的文档或整张表，撤销对应审计编号即可恢复。 */
export interface RecycleItem { id: number; at: string; operator: string; kind: "kb" | "db"; name: string; chars?: number; rows?: number }
export interface RecycleView { workspace: string; items: RecycleItem[] }
/** 待审资料（库开启 materials.review 后非管理员的上传先进这里）。 */
export interface PendingMaterial {
  id: number; at: string; person: string; kind: "kb" | "db"; filename: string; status: string;
  reviewer: string | null; reviewedAt: string | null; result: string | null; reason: string | null;
}
export interface PendingMaterialsView { workspace: string; items: PendingMaterial[] }
/** 整张图里的一个实体和一条关系：只有画图要用的字段，不带属性。 */
export interface WholeNode { id: string; label: string; type: string }
export interface WholeEdge { source: string; target: string; relation: string; weight: number }
/** view/graph?full=1 才带。实体或关系超过记忆服务的上限时只有连接最多的那些，truncated 为真。 */
export interface WholeGraph { nodes: WholeNode[]; edges: WholeEdge[]; truncated: boolean }
export interface GraphExtractStat {
  source: string; total: number; active: number; archived: number; withdrawn: number; manual: number;
  recalls: number; recalled: number; confidence: number;
}
export interface GraphView {
  workspace: string; nodes: number; edges: number; nodeTypes: Record<string, number>; relations: Record<string, number>;
  entities: GraphNode[]; around: { center: GraphNode; nodes: GraphNode[]; edges: GraphEdge[] } | null; missing: string;
  /** 记忆服务的版本较旧时没有这一项，页面就不画全图。 */
  graph?: WholeGraph;
  /** 按来源文档聚合的抽取关系表现；旧版记忆服务没有这一项。 */
  extractStats?: GraphExtractStat[];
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

/* ---- 团队提案与标记（/admin/team-proposals） ---- */

/** 团队记忆的受众范围：两组都为空表示面向全团队。 */
export interface Audience { persons: string[]; groups: string[] }

/** 成员对一条团队记忆写下的不同理解。open 等待管理员合并（merged）或忽略（dismissed）。 */
export interface Perspective { id: string; person: string; content: string; status: string; createdAt?: string; updatedAt?: string; resolvedBy?: string; resolvedAt?: string }

/** 一条待审的团队记忆候选，或者一条被成员标记的团队记忆。 */
export interface TeamProposal {
  id: string; kind: string; content: string; person: string; layer: "team"; origin: string;
  reviewStatus: string; people: string[]; sourceIds: string[]; conflicts: string[];
  suggestedSupersedes: string; flags: unknown[]; submittedBy: string; approvedBy: string; approvedAt: string;
  rejectedReason: string; occurredAt: string; createdAt: number;
  /** 依据只有一个人：审核时提醒管理员，避免个人结论直接变成全团队记忆。 */
  singleSource?: boolean;
  audience?: Audience;
  perspectives?: Perspective[];
  confirmations?: Array<{ person: string; at: string }>;
  confirmCount?: number;
}
export interface TeamProposalsView { workspace: string; state: string; items: TeamProposal[] }

/* ---- 来源资料（/admin/materials） ---- */

export interface MaterialItem {
  id: string; tool: string; label: string; status: string; chars: number; sha256: string;
  createdAt: number; memories: number; memoriesTotal: number;
}
export interface MaterialsView { workspace: string; items: MaterialItem[] }

/* ---- 请求追踪（/admin/requests） ---- */

export interface RequestTraceItem {
  trace_id: string; tool: string; profile: string; caller: string; person: string; transport: string;
  status: string; started_at: string; duration_ms: number; [key: string]: unknown;
}
export interface RequestTraceView {
  items: RequestTraceItem[]; total: number; page: number; limit: number; enabled: boolean;
  request?: RequestTraceItem | null; spans?: Array<Record<string, unknown>>;
}

/* ---- 记忆服务上已有的库 ---- */

export interface LibraryItem { name: string; registered: boolean }
export interface LibrariesView { items: LibraryItem[]; current: string; unregistered: string[] }

/* ---- 成员登录视图（/api/member/*，管理端用成员的短时令牌问记忆服务的 /member/*） ---- */

export interface MemberMemorySummary {
  id: string; kind: string; layer: Layer; person: string; excerpt: string;
  recallCount: number; lastRecalledAt: number | null; createdAt: number; validTo: string;
  audience?: Audience | null; perspectiveCount?: number; confirmCount?: number;
}
export interface MemberMemory extends MemberMemorySummary {
  content: string; agent: string; origin: string; reviewStatus: string;
  updatedAt: number; occurredAt: string; validFrom: string; supersedes: string; sourceCount: number;
  device?: DeviceInfo; perspectives?: Array<{ person: string; content: string }>;
}
export interface MemberMemoryList { total: number; offset: number; limit: number; items: MemberMemorySummary[] }
export interface MemberPersonCount { person: string; layer: Layer; count: number }
export interface MemberOverview {
  mode: string; workspace: string; person: string; readable: string[]; generatedAt: number;
  total: number; layers: { team: number; mine: number; others: number }; recent30: number;
  byKind: Record<string, number>; byOrigin: Record<string, number>;
  byPerson: MemberPersonCount[]; trend: DayCount[];
  topRecalled: MemberMemorySummary[]; expiring: MemberMemorySummary[]; recent: MemberMemorySummary[];
}
