import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Collapse, Descriptions, Empty, Input, InputNumber, Modal, Segmented, Select, Space, Statistic, Switch, Table, Tag, Typography } from "antd";
import { ApiError, send } from "../api/client";
import { deviceTypeLabel, type DbView, type DeviceItem, type DevicesView, type DreamView, type EvolutionView, type GraphEdge, type GraphNode, type GraphView, type KbView, type MaterialItem, type MaterialsView, type RequestTraceItem, type RequestTraceView, type ShortcutsView, type SkillsView } from "../api/types";
import { textWidth, typeColors } from "./graphLayout";
import { WholeGraphCard } from "./WholeGraph";
import { errorText, formatTime, LoadError, Mono, relativeTime, useAdmin, useSession } from "./common";

const SECTIONS = [["devices", "接入设备"], ["kb", "知识库"], ["db", "数据表"], ["graph", "图谱"], ["shortcuts", "常用语与沉淀"], ["skills", "技能"], ["materials", "来源资料"], ["requests", "请求追踪"]];
const PROVIDERS: Record<string, string> = { keyword: "关键词", chroma: "向量（Chroma）", lancedb: "向量（LanceDB）" };
const FILE_KINDS: Record<string, string> = { docs: "资料", chunks: "分块", triplets: "三元组", tables: "数据", images: "图片" };
type GraphAround = NonNullable<GraphView["around"]>;

function fmtSize(bytes: number) {
  if (bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/** 一个维度读不到时的提示。记忆服务版本旧（接口返回 404）和管理平台连不上它，说法不一样。 */
function Problem({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  if (error instanceof ApiError && error.status === 409) {
    return <Alert type="warning" showIcon message={error.message} style={{ margin: "12px 16px" }} />;
  }
  return <div style={{ margin: "12px 16px" }}><LoadError error={error} onRetry={onRetry} /></div>;
}

/** 一个库里除了记忆正文以外的几样东西。base 是 /api/workspaces/<团队> 或 /api/personal。 */
export function DimensionViews({ base }: { base: string }) {
  const [section, setSection] = useState("kb");
  return <div className="dimension-views">
    <div className="panel-toolbar"><Segmented value={section} onChange={setSection} options={SECTIONS.map(([value, label]) => ({ value, label }))} /></div>
    {section === "devices" ? <DevicesSection base={base} /> : null}
    {section === "kb" ? <KbSection base={base} /> : null}
    {section === "db" ? <DbSection base={base} /> : null}
    {section === "graph" ? <GraphSection base={base} /> : null}
    {section === "shortcuts" ? <ShortcutsSection base={base} /> : null}
    {section === "skills" ? <SkillsSection base={base} /> : null}
    {section === "materials" ? <MaterialsSection base={base} /> : null}
    {section === "requests" ? <RequestsSection base={base} /> : null}
  </div>;
}

function DevicesSection({ base }: { base: string }) {
  const view = useAdmin<DevicesView>(`view-devices-${base}`, `${base}/view/devices`, { retry: false });
  const items = view.data?.items ?? [];
  return <>
    <Problem error={view.error} onRetry={() => void view.refetch()} />
    {view.data && <>
      <div className="view-stats">
        <Statistic title="已记录设备" value={items.length} />
        <Statistic title="令牌绑定" value={items.filter(item => item.verified).length} />
        <Statistic title="已入图谱" value={items.filter(item => item.graphSynced).length} />
        <Statistic title="关联记忆" value={items.reduce((sum, item) => sum + (item.memoryCount || 0), 0)} />
      </div>
      <Table<DeviceItem> rowKey="id" size="small" pagination={items.length > 20 ? { pageSize: 20, hideOnSinglePage: true } : false}
        dataSource={items} locale={{ emptyText: <Empty description="还没有接入过带设备信息的终端" /> }}
        columns={[
          { title: "设备", key: "dev", render: (_, row) => <Space size={6} wrap>
            <Tag color="cyan" bordered={false}>{deviceTypeLabel(row.type)}</Tag>
            <strong>{row.name || row.id}</strong>
            <Mono>{row.id}</Mono>
            {row.platform ? <Tag bordered={false}>{row.platform}</Tag> : null}
          </Space> },
          { title: "归属", key: "owner", width: 150, render: (_, row) => <Space size={4}>
            <Tag color={row.layer === "team" ? "blue" : "gold"} bordered={false}>{row.layer === "team" ? "团队共享" : row.owner || "个人"}</Tag>
          </Space> },
          { title: "智能体", dataIndex: "agents", render: (agents: string[]) => agents?.length
            ? <Space size={4} wrap>{agents.map(name => <Tag key={name} bordered={false}><Mono>{name}</Mono></Tag>)}</Space>
            : <Typography.Text type="secondary">—</Typography.Text> },
          { title: "状态", key: "flags", width: 150, render: (_, row) => <Space size={4} wrap>
            {row.verified ? <Tag color="success" bordered={false}>令牌绑定</Tag> : <Tag bordered={false}>客户端声明</Tag>}
            {row.graphSynced ? <Tag color="purple" bordered={false}>已入图谱</Tag> : null}
          </Space> },
          { title: "记忆数", dataIndex: "memoryCount", width: 80, align: "right" },
          { title: "最近活跃", dataIndex: "lastSeenAt", width: 120, render: (value: number) => value ? <span title={formatTime(value)}>{relativeTime(value)}</span> : "—" },
        ]} />
    </>}
  </>;
}

function KbSection({ base }: { base: string }) {
  const view = useAdmin<KbView>(`view-kb-${base}`, `${base}/view/kb`, { retry: false });
  const data = view.data;
  const files = data ? [...data.documents].sort((a, b) => a.path.localeCompare(b.path)) : [];
  return <>
    <Problem error={view.error} onRetry={() => void view.refetch()} />
    {data && <>
      <div className="view-stats">
        <Statistic title="文档" value={data.documentCount} />
        <Statistic title="分块" value={data.chunks ?? "—"} />
        <Statistic title="索引" value={PROVIDERS[data.provider] || "未建索引"} />
      </div>
      {data.reason ? <Alert type={data.available ? "info" : "warning"} showIcon message={data.reason} style={{ margin: "0 16px 12px" }} /> : null}
      <Table<KbView["documents"][number]> rowKey="path" size="small" pagination={files.length > 20 ? { pageSize: 20, hideOnSinglePage: true } : false}
        dataSource={files} locale={{ emptyText: <Empty description="资料目录里还没有文件" /> }}
        columns={[
          { title: "类别", dataIndex: "kind", width: 90, render: (kind: string) => <Tag bordered={false}>{FILE_KINDS[kind] || kind}</Tag> },
          { title: "路径", dataIndex: "path", render: (path: string) => <Mono>{path}</Mono> },
          { title: "大小", dataIndex: "size", width: 100, align: "right", render: (size: number) => fmtSize(size) },
        ]} />
    </>}
  </>;
}

function DbSection({ base }: { base: string }) {
  const view = useAdmin<DbView>(`view-db-${base}`, `${base}/view/db`, { retry: false });
  const data = view.data;
  return <>
    <Problem error={view.error} onRetry={() => void view.refetch()} />
    {data && !data.available ? <Alert type="warning" showIcon message={data.reason} style={{ margin: 16 }} /> : null}
    {data && data.available && !data.tables.length ? <Empty description={data.reason || "还没有数据表"} style={{ padding: 24 }} /> : null}
    {data && data.tables.length > 0 && <>
      <div className="view-stats">
        <Statistic title="表" value={data.tableCount} />
        <Statistic title="列" value={data.tables.reduce((sum, item) => sum + item.columns.length, 0)} />
        <Statistic title="行" value={data.tables.reduce((sum, item) => sum + (item.rows || 0), 0)} />
      </div>
      <Collapse className="table-list" items={data.tables.map(item => ({
        key: item.name,
        label: <Space><Mono>{item.name}</Mono><Typography.Text type="secondary">{item.rows === null ? "行数读不到" : `${item.rows} 行`}</Typography.Text></Space>,
        children: <Table<DbView["tables"][number]["columns"][number]> rowKey="name" size="small" pagination={false} dataSource={item.columns}
          columns={[
            { title: "列", dataIndex: "name", render: (name: string) => <Mono>{name}</Mono> },
            { title: "类型", dataIndex: "type", width: 140, render: (type: string) => type || "—" },
            { title: "可空", dataIndex: "nullable", width: 80, render: (nullable: boolean) => nullable ? "是" : "否" },
            { title: "主键", dataIndex: "primary", width: 80, render: (primary: boolean) => primary ? "是" : "" },
          ]} />,
      }))} />
    </>}
  </>;
}

  function GraphSection({ base }: { base: string }) {
    const [query, setQuery] = useState({ q: "", entity: "" });
    // 全图收起没收起记在这里：下面那一块在搜索、选实体时会整块重建，记在面板自己身上会一选实体就展开。
    const [folded, setFolded] = useState(false);
  const search = new URLSearchParams();
  if (query.q) search.set("q", query.q);
  if (query.entity) search.set("entity", query.entity);
  const view = useAdmin<GraphView>(`view-graph-${base}`, `${base}/view/graph?${search.toString()}`, { retry: false });
  // 整张图单独取一次：搜索和选中实体只改下面的小列表，不用每次都重传全部实体和关系。
  const whole = useAdmin<GraphView>(`view-graph-whole-${base}`, `${base}/view/graph?full=1`, { retry: false });
  const data = view.data;
  const graph = whole.data?.graph;
  const colors = useMemo(() => typeColors(data?.nodeTypes ?? {}), [data?.nodeTypes]);
  const pick = (id: string) => setQuery({ q: query.q, entity: id });
  return <>
    <Problem error={view.error} onRetry={() => void view.refetch()} />
    {data && <>
      <div className="view-stats">
        <Statistic title="节点" value={data.nodes} />
        <Statistic title="关系" value={data.edges} />
        <Statistic title="实体类型" value={Object.keys(data.nodeTypes).length} />
        <Statistic title="关系类型" value={Object.keys(data.relations).length} />
      </div>
      <div className="panel-toolbar">
        <Input.Search size="small" allowClear placeholder="按名称或标识搜实体" style={{ width: 240 }} onSearch={value => setQuery({ q: value.trim(), entity: "" })} />
        {query.entity ? <Button size="small" onClick={() => setQuery({ q: query.q, entity: "" })}>清除选中</Button> : null}
        <span className="spacer" />
        <Typography.Text type="secondary">类型：</Typography.Text>
        {Object.entries(data.nodeTypes).map(([name, count]) => <span key={name} className="type-key"><i style={{ background: colors[name] }} />{name} {count}</span>)}
        <Typography.Text type="secondary">关系：</Typography.Text>
        {Object.entries(data.relations).map(([name, count]) => <Tag key={name} bordered={false}>{name} {count}</Tag>)}
      </div>
      <Problem error={whole.error} onRetry={() => void whole.refetch()} />
      {whole.isSuccess && !graph ? <Typography.Paragraph type="secondary" style={{ margin: "0 16px 12px" }}>记忆服务的版本较旧，更新后这里会显示整张图。</Typography.Paragraph> : null}
      {graph ? (graph.nodes.length
        ? <WholeGraphCard graph={graph} total={{ nodes: data.nodes, edges: data.edges }} counts={data.nodeTypes} selected={query.entity} onSelect={pick}
          folded={folded} onFold={setFolded} />
        : <Empty description="图谱里还没有实体和关系" style={{ padding: 24 }} />) : null}
      {data.missing ? <Alert type="warning" showIcon message={`没有找到标识为 ${data.missing} 的实体`} style={{ margin: "0 16px 12px" }} /> : null}
      {query.q && !data.entities.length ? <Empty description="没有匹配的实体" style={{ padding: 16 }} /> : null}
      {data.entities.length > 0 ? <ul className="memory-list">{data.entities.map(entity => (
        <li key={entity.id} onClick={() => pick(entity.id)}>
          <span className="memory-tags"><Tag bordered={false}>{entity.label}</Tag><Tag bordered={false}>{entity.type}</Tag></span>
          <span className="memory-text"><Mono>{entity.id}</Mono></span>
          <span className="memory-when">看邻居</span>
        </li>
      ))}</ul> : null}
      {!query.q && !query.entity && !graph ? <Empty description="搜一个实体，看它连着什么" style={{ padding: 24 }} /> : null}
      {data.around ? <div className="graph-pane">
        <Typography.Title level={5} style={{ margin: "0 16px" }}>{data.around.center.label} 的邻居 <Typography.Text type="secondary">{data.around.edges.length} 条关系</Typography.Text></Typography.Title>
        <NeighborGraph around={data.around} />
        <Table<GraphEdge> rowKey={(_, index) => String(index)} size="small" pagination={false}
          dataSource={data.around.edges}
          columns={[
            { title: "方向", dataIndex: "direction", width: 90, render: (direction: string) => direction === "out" ? "指出去" : "指进来" },
            { title: "关系", dataIndex: "relation", width: 160 },
            { title: "对方", render: (_, edge) => edge.source === data.around!.center.id ? edge.target : edge.source },
            { title: "权重", dataIndex: "weight", width: 80 },
          ]} />
      </div> : null}
    </>}
  </>;
}

/** 连到邻居的那条关系，加上邻居本身。邻居可能不在 around.nodes 里（被截掉了），这时只有标识。 */
interface Neighbour { edge: GraphEdge; node: GraphNode }
const RING_LIMIT = 8, FAN_LIMIT = 24;
const shortName = (label: string) => (label.length > 14 ? `${label.slice(0, 13)}…` : label);

/** 选中实体的直接关系。不超过 8 条时邻居围成一圈，关系名写在连线上；再多圈里会挤成一团，改成一列排开。 */
function NeighborGraph({ around }: { around: GraphAround }) {
  const center = around.center.id;
  const known = new Map(around.nodes.map(node => [node.id, node]));
  const rows: Neighbour[] = around.edges.map(edge => {
    const id = edge.source === center ? edge.target : edge.source;
    return { edge, node: known.get(id) ?? { id, label: id, type: "entity", props: {} } };
  });
  return rows.length <= RING_LIMIT ? <NeighbourRing around={around} rows={rows} /> : <NeighbourFan around={around} rows={rows} />;
}

function NeighbourRing({ around, rows }: { around: GraphAround; rows: Neighbour[] }) {
  const width = 640, height = 300, cx = width / 2, cy = height / 2, radius = 96;
  const spot = (index: number): [number, number] => {
    const angle = (2 * Math.PI * index) / rows.length - Math.PI / 2;
    return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
  };
  return <svg className="neighbor-graph" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${around.center.label} 的邻居`}>
    {rows.map(({ edge }, index) => {
      const [x, y] = spot(index), dx = (x - cx) / radius, dy = (y - cy) / radius;
      const sx = cx + dx * 13, sy = cy + dy * 13, tx = x - dx * 10, ty = y - dy * 10;
      return <g key={index}>
        <line x1={sx} y1={sy} x2={tx} y2={ty} />
        {/* 关系名靠近邻居那一端：越往外，相邻两条线隔得越开，也不会压到中间的实体上。 */}
        <text className="is-label" x={sx + (tx - sx) * 0.62} y={sy + (ty - sy) * 0.62} textAnchor="middle" dominantBaseline="central">{edge.relation}</text>
      </g>;
    })}
    {rows.map(({ node }, index) => {
      const [x, y] = spot(index), side = (x - cx) / radius;
      // 名称写在圈的外侧：在两侧的从实体往两边写，在上下的居中写在上面或下面。
      const anchor = Math.abs(side) < 0.35 ? "middle" : side > 0 ? "start" : "end";
      return <g key={node.id}>
        <circle cx={x} cy={y} r={7} />
        <text x={x + (anchor === "middle" ? 0 : side > 0 ? 16 : -16)} y={anchor === "middle" ? y + (y < cy ? -18 : 18) : y}
          textAnchor={anchor} dominantBaseline="central">{shortName(node.label)}</text>
      </g>;
    })}
    <circle className="is-center" cx={cx} cy={cy} r={11} />
    <text x={cx} y={cy - 20} textAnchor="middle" dominantBaseline="central">{shortName(around.center.label)}</text>
  </svg>;
}

/** 关系多的时候：选中的实体在左边，邻居在右边排成一列，每行写关系和对方。 */
function NeighbourFan({ around, rows }: { around: GraphAround; rows: Neighbour[] }) {
  const shown = rows.slice(0, FAN_LIMIT), rowHeight = 26, width = 640;
  const height = Math.max(120, shown.length * rowHeight + 40), middle = height / 2, x0 = 170, x1 = 380;
  const rowY = (index: number) => 26 + index * rowHeight;
  return <svg className="neighbor-graph" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${around.center.label} 的邻居`}>
    {shown.map(({ edge }, index) => {
      const y = rowY(index), outward = edge.source === around.center.id;
      return <line key={index} x1={outward ? x0 + 13 : x1 - 10} y1={outward ? middle : y} x2={outward ? x1 - 10 : x0 + 13} y2={outward ? y : middle} />;
    })}
    {shown.map(({ edge, node }, index) => {
      const y = rowY(index), arrow = edge.source === around.center.id ? "→ " : "← ";
      return <g key={index}>
        <circle cx={x1} cy={y} r={6} />
        <text className="is-label" x={x1 + 16} y={y} dominantBaseline="central">{arrow}{edge.relation}</text>
        <text x={x1 + 16 + textWidth(`${arrow}${edge.relation}`, 11) + 12} y={y} dominantBaseline="central">{shortName(node.label)}</text>
      </g>;
    })}
    <circle className="is-center" cx={x0} cy={middle} r={11} />
    <text x={x0 - 18} y={middle} textAnchor="end" dominantBaseline="central">{shortName(around.center.label)}</text>
    {rows.length > shown.length ? <text className="is-label" x={x1 + 16} y={rowY(shown.length)} dominantBaseline="central">还有 {rows.length - shown.length} 条，见下面的列表</text> : null}
  </svg>;
}

function ShortcutsSection({ base }: { base: string }) {
  const view = useAdmin<ShortcutsView>(`view-shortcuts-${base}`, `${base}/view/shortcuts`, { retry: false });
  const data = view.data;
  return <>
    <Problem error={view.error} onRetry={() => void view.refetch()} />
    {data && <Collapse className="table-list" defaultActiveKey={["dream", "shortcuts"]} items={[
      {
        key: "dream", label: "经验沉淀",
        children: <DreamSection base={base} />,
      },
      {
        key: "shortcuts",
        label: <Space>常用语<Typography.Text type="secondary">{data.items.length} 条</Typography.Text></Space>,
        children: data.items.length ? <ul className="memory-list">{data.items.map(item => (
          <li key={item.id}>
            <span className="memory-text">{item.description}{item.scene ? ` · ${item.scene}` : ""}</span>
            <span className="memory-when">{item.tags.map(tag => <Tag key={tag} bordered={false}>{tag}</Tag>)}更新于 {formatTime(item.updatedAt)}</span>
          </li>
        ))}</ul> : <Empty description="还没有常用语" style={{ padding: 24 }} />,
      },
    ]} />}
    {data && data.scope === "team" ? <Typography.Paragraph type="secondary" style={{ margin: "4px 16px 12px" }}>
      团队模式下常用语按团队打标签，所有团队存在同一个库里；这里只列当前团队的。沉淀时机是记忆服务整个进程的设置，对所有团队生效。
    </Typography.Paragraph> : null}
  </>;
}

type DreamValues = Pick<DreamView, "enabled" | "idleSeconds" | "accumulateRounds" | "accumulateMaxChars" | "intervalSeconds">;
type DreamNumber = Exclude<keyof DreamValues, "enabled">;
const DREAM_FIELDS: [DreamNumber, string, number][] = [
  ["idleSeconds", "空闲多少秒后开始", 0], ["accumulateRounds", "攒够几轮对话", 1],
  ["accumulateMaxChars", "单次最多处理多少字", 1], ["intervalSeconds", "两次之间间隔多少秒", 1],
];
const pick = (dream: DreamView): DreamValues => ({
  enabled: dream.enabled, idleSeconds: dream.idleSeconds, accumulateRounds: dream.accumulateRounds,
  accumulateMaxChars: dream.accumulateMaxChars, intervalSeconds: dream.intervalSeconds,
});

function DreamSection({ base }: { base: string }) {
  const { message } = App.useApp();
  const client = useQueryClient(), account = useSession()?.user.username;
  const dream = useAdmin<DreamView>(`view-dream-${base}`, `${base}/view/dream`, { retry: false });
  const evolution = useAdmin<EvolutionView>(`view-evolution-${base}`, `${base}/view/evolution`, { retry: false });
  const [values, setValues] = useState<DreamValues | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (dream.data) setValues(pick(dream.data)); }, [dream.data]);
  const data = dream.data;
  const save = async () => {
    if (!values) return;
    setSaving(true);
    try {
      await send("POST", `${base}/view/dream`, values);
      message.success("沉淀时机已保存");
      void client.invalidateQueries({ queryKey: [account] });
    } catch (cause) {
      message.error(errorText(cause, "保存失败"));
    } finally {
      setSaving(false);
    }
  };
  return <>
    <Problem error={dream.error} onRetry={() => void dream.refetch()} />
    {data && <>
      <Descriptions size="small" column={3}>
        <Descriptions.Item label="状态">{data.enabled ? "开启" : "关闭"}</Descriptions.Item>
        <Descriptions.Item label="后台">{data.running ? "正在沉淀" : "空闲"}</Descriptions.Item>
        <Descriptions.Item label="上次运行">{data.lastRunAt ? formatTime(data.lastRunAt / 1000) : "还没运行过"}</Descriptions.Item>
        <Descriptions.Item label="排队会话">{data.pendingSessions}</Descriptions.Item>
        <Descriptions.Item label="排队素材">{data.pendingMaterials}</Descriptions.Item>
        <Descriptions.Item label="生成方式">{evolution.data?.modelMode === "configured" ? "服务自己请求模型" : "交回当前智能体的模型作答"}</Descriptions.Item>
      </Descriptions>
      {evolution.data?.lastModelError ? <Alert type="warning" showIcon message={String(evolution.data.lastModelError).slice(0, 300)} style={{ marginBottom: 12 }} /> : null}
      {values ? <Space wrap className="dream-form">
        <Switch checked={values.enabled} onChange={enabled => setValues({ ...values, enabled })} checkedChildren="空闲后自动沉淀" unCheckedChildren="关闭自动沉淀" />
        {DREAM_FIELDS.map(([key, label, min]) => <label key={key} className="field">{label}
          <InputNumber min={min} precision={0} value={values[key]} onChange={value => setValues({ ...values, [key]: Number(value ?? min) })} />
        </label>)}
        <Button type="primary" loading={saving} onClick={() => void save()}>保存沉淀时机</Button>
        <Typography.Text type="secondary">这是记忆服务整个进程的设置，对所有库生效。</Typography.Text>
      </Space> : null}
    </>}
  </>;
}

function SkillsSection({ base }: { base: string }) {
  const view = useAdmin<SkillsView>(`view-skills-${base}`, `${base}/view/skills`, { retry: false });
  const data = view.data;
  const items = data ? [...data.items].sort((a, b) => a.name.localeCompare(b.name)) : [];
  return <>
    <Problem error={view.error} onRetry={() => void view.refetch()} />
    {data ? <Table<SkillsView["items"][number]> rowKey="name" size="small" pagination={false} dataSource={items}
      locale={{ emptyText: <Empty description="还没有技能" /> }}
      columns={[
        { title: "技能", dataIndex: "name", width: 200, render: (name: string, item) => <Space><Mono>{name}</Mono><Tag bordered={false} color={item.source === "profile" ? "purple" : "default"}>{item.source === "profile" ? "库内" : "内置"}</Tag></Space> },
        { title: "说明", dataIndex: "description" },
        { title: "关键词", dataIndex: "keywords", width: 260, render: (keywords: string[]) => keywords.join("、") },
        { title: "版本", dataIndex: "version", width: 90 },
      ]} /> : null}
    {data ? <Typography.Paragraph type="secondary" style={{ margin: "4px 16px 12px" }}>库里的技能会覆盖同名的内置技能。</Typography.Paragraph> : null}
  </>;
}

const MATERIAL_STATUS: Record<string, { label: string; color: string }> = {
  pending: { label: "排队中", color: "default" }, running: { label: "处理中", color: "processing" },
  done: { label: "已处理", color: "success" }, failed: { label: "处理失败", color: "error" },
  withdrawn: { label: "已撤回", color: "default" },
};

/** 交给后台沉淀的资料：是什么、处理到哪一步、抽出了几条记忆；可以撤回（默认归档抽出的记忆，彻底删除时一并删掉）。 */
function MaterialsSection({ base }: { base: string }) {
  const { message } = App.useApp();
  const client = useQueryClient(), account = useSession()?.user.username;
  const view = useAdmin<MaterialsView>(`materials-${base}`, `${base}/materials`, { retry: false });
  const [confirming, setConfirming] = useState<MaterialItem>();
  const [hard, setHard] = useState(false);
  const withdraw = useMutation({
    mutationFn: (item: MaterialItem) => send<{ memories: number; hard: boolean }>("POST", `${base}/materials/${encodeURIComponent(item.id)}/withdraw`, { hard }),
    onSuccess: result => {
      message.success(result.hard ? `已撤回并彻底删除它抽出的 ${result.memories} 条记忆` : `已撤回，归档了它抽出的 ${result.memories} 条记忆`);
      setConfirming(undefined);
      void client.invalidateQueries({ queryKey: [account] });
    },
    onError: cause => message.error(errorText(cause, "撤回失败")),
  });
  const items = view.data?.items ?? [];
  return <>
    <Problem error={view.error} onRetry={() => void view.refetch()} />
    {view.data && <Table<MaterialItem> rowKey="id" size="small" loading={view.isLoading} dataSource={items}
      pagination={items.length > 20 ? { pageSize: 20, hideOnSinglePage: true } : false}
      locale={{ emptyText: <Empty description="还没有交给后台沉淀的资料" /> }}
      columns={[
        { title: "资料", key: "label", render: (_, row) => <div className="cell-title"><strong>{row.label || row.id}</strong>
          <span><Mono>{row.tool || "—"}</Mono> · {row.chars} 字 · {row.id}</span></div> },
        { title: "状态", dataIndex: "status", width: 100, render: (status: string) => { const tag = MATERIAL_STATUS[status];
          return <Tag color={tag?.color ?? "default"} bordered={false}>{tag?.label ?? (status || "—")}</Tag>; } },
        { title: "抽出的记忆", key: "memories", width: 120, render: (_, row) => row.memories === row.memoriesTotal ? row.memoriesTotal : `${row.memories} / ${row.memoriesTotal}` },
        { title: "交给后台", dataIndex: "createdAt", width: 120, render: (value: number) => <span title={formatTime(value)}>{relativeTime(value)}</span> },
        { title: "", key: "actions", width: 100, render: (_, row) => row.status === "withdrawn"
          ? <Typography.Text type="secondary">已撤回</Typography.Text>
          : <Button type="link" danger size="small" onClick={() => { setConfirming(row); setHard(false); }}>撤回</Button> },
      ]} />}
    <Modal title="撤回这份资料" open={!!confirming} onCancel={() => setConfirming(undefined)} okText={hard ? "撤回并彻底删除" : "撤回"}
      okButtonProps={{ danger: true }} cancelText="取消" confirmLoading={withdraw.isPending}
      onOk={() => confirming && withdraw.mutate(confirming)} destroyOnHidden>
      {confirming && <>
        <Typography.Paragraph>撤回后，这份资料不再参与后台沉淀，它抽出的记忆{hard ? "会被彻底删除（包括已经归档的）" : "会被归档，召回不再返回，之后可以在记忆里恢复"}。</Typography.Paragraph>
        <Space>
          <Switch checked={hard} onChange={setHard} checkedChildren="彻底删除" unCheckedChildren="只归档" />
          <Typography.Text type="secondary">{confirming.label || confirming.id} · 抽出 {confirming.memoriesTotal} 条</Typography.Text>
        </Space>
      </>}
    </Modal>
  </>;
}

const TRACE_STATUS: Record<string, { label: string; color: string }> = {
  ok: { label: "成功", color: "success" }, error: { label: "失败", color: "error" },
};

/** 记忆服务记下的工具调用追踪：每次调用做了什么、花了多久。按工具、调用人、状态、耗时筛。 */
function RequestsSection({ base }: { base: string }) {
  const [filters, setFilters] = useState({ tool: "", caller: "", status: "", min_ms: "", sort: "", page: 1 });
  const [openId, setOpenId] = useState<string>();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== "" && value !== 0 && value !== 1) params.set(key, String(value));
  if (filters.page > 1) params.set("page", String(filters.page));
  const view = useAdmin<RequestTraceView>(`view-requests-${base}`, `${base}/view/requests?${params}`, { retry: false });
  const detail = useAdmin<RequestTraceView>("view-requests-detail", `${base}/view/requests?trace_id=${encodeURIComponent(openId ?? "")}`, { enabled: !!openId, retry: false });
  const data = view.data;
  const items = data?.items ?? [];
  const patch = (part: Partial<typeof filters>) => setFilters(current => ({ ...current, page: 1, ...part }));
  return <>
    <Problem error={view.error} onRetry={() => void view.refetch()} />
    {data && !data.enabled ? <Alert type="info" showIcon message="记忆服务没有开启请求追踪，这里暂时没有记录" style={{ margin: "0 16px 12px" }} /> : null}
    <div className="panel-toolbar">
      <Input.Search size="small" allowClear placeholder="工具名，如 memory_recall" style={{ width: 200 }} onSearch={value => patch({ tool: value.trim() })} />
      <Input size="small" allowClear placeholder="调用人" style={{ width: 130 }} onChange={event => patch({ caller: event.target.value.trim() })} />
      <Select size="small" allowClear value={filters.status || undefined} placeholder="全部状态" style={{ width: 100 }}
        onChange={status => patch({ status: status ?? "" })} options={[{ value: "ok", label: "成功" }, { value: "error", label: "失败" }]} />
      <InputNumber size="small" min={0} placeholder="最慢多少 ms" style={{ width: 130 }} onChange={value => patch({ min_ms: value ? String(value) : "" })} />
      <Select size="small" allowClear value={filters.sort || undefined} placeholder="按时间" style={{ width: 110 }}
        onChange={sort => patch({ sort: sort ?? "" })} options={[{ value: "duration", label: "按耗时" }]} />
      <span className="spacer" />
      <Typography.Text type="secondary">共 {data?.total ?? 0} 条</Typography.Text>
    </div>
    <Table<RequestTraceItem> rowKey="trace_id" size="small" loading={view.isLoading} dataSource={items}
      pagination={data && data.total > data.limit ? { current: data.page, pageSize: data.limit, total: data.total, showSizeChanger: false,
        onChange: page => setFilters(current => ({ ...current, page })) } : false}
      onRow={row => ({ onClick: () => setOpenId(row.trace_id) })}
      rowClassName="clickable-row"
      locale={{ emptyText: <Empty description="没有符合条件的请求记录" /> }}
      columns={[
        { title: "时间", dataIndex: "started_at", width: 170, render: (value: string) => value ? formatTime(Date.parse(value) / 1000) : "—" },
        { title: "工具", dataIndex: "tool", render: (tool: string) => <Mono>{tool}</Mono> },
        { title: "调用人", key: "caller", width: 180, render: (_, row) => <Space size={4}><Mono>{row.caller || "—"}</Mono>{row.person && row.person !== row.caller ? <Mono>{row.person}</Mono> : null}</Space> },
        { title: "状态", dataIndex: "status", width: 80, render: (status: string) => { const tag = TRACE_STATUS[status];
          return <Tag color={tag?.color ?? "default"} bordered={false}>{tag?.label ?? (status || "—")}</Tag>; } },
        { title: "耗时", dataIndex: "duration_ms", width: 100, align: "right", render: (value: number) => value === undefined || value === null ? "—" : `${Math.round(value)} ms` },
      ]} />
    <Modal title="请求详情" open={!!openId} onCancel={() => setOpenId(undefined)} footer={null} width={720} destroyOnHidden>
      {detail.error ? <Alert type="error" showIcon message={errorText(detail.error, "读取失败")} /> : detail.data?.request ? <>
        <Descriptions size="small" column={2} bordered>
          <Descriptions.Item label="工具"><Mono>{detail.data.request.tool}</Mono></Descriptions.Item>
          <Descriptions.Item label="状态">{detail.data.request.status}</Descriptions.Item>
          <Descriptions.Item label="调用人">{detail.data.request.caller || "—"}</Descriptions.Item>
          <Descriptions.Item label="成员">{detail.data.request.person || "—"}</Descriptions.Item>
          <Descriptions.Item label="开始">{formatTime(Date.parse(detail.data.request.started_at) / 1000)}</Descriptions.Item>
          <Descriptions.Item label="耗时">{Math.round(Number(detail.data.request.duration_ms) || 0)} ms</Descriptions.Item>
          <Descriptions.Item label="追踪编号" span={2}><Mono>{detail.data.request.trace_id}</Mono></Descriptions.Item>
        </Descriptions>
        {detail.data.spans?.length ? <Table<Record<string, unknown>> rowKey={(_, index) => String(index)} size="small" style={{ marginTop: 12 }}
          dataSource={detail.data.spans} pagination={false}
          columns={[
            { title: "阶段", dataIndex: "name", render: (name: unknown) => <Mono>{String(name ?? "—")}</Mono> },
            { title: "类型", dataIndex: "kind", width: 100 },
            { title: "偏移", dataIndex: "offset_ms", width: 90, render: (value: unknown) => `${Math.round(Number(value) || 0)} ms` },
            { title: "耗时", dataIndex: "duration_ms", width: 90, render: (value: unknown) => `${Math.round(Number(value) || 0)} ms` },
          ]} /> : null}
      </> : <Empty description={detail.isLoading ? "加载中…" : "没有找到这条追踪记录"} />}
    </Modal>
  </>;
}
