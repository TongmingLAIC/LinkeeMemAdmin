import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Collapse, Descriptions, Empty, Input, InputNumber, Modal, Popconfirm, Segmented, Select, Space, Statistic, Switch, Table, Tag, Typography, Upload } from "antd";
import { ApiError, api, send } from "../api/client";
import { deviceTypeLabel, type DbRowsView, type DbView, type DeviceItem, type DevicesView, type DreamView, type EvolutionView, type GraphEdge, type GraphExtractStat, type GraphNode, type GraphView, type KbDocumentDetail, type KbVersion, type KbVersionsView, type KbView, type MaterialAuditView, type MaterialItem, type MaterialsView, type PendingMaterial, type PendingMaterialsView, type RecycleView, type RequestTraceItem, type RequestTraceView, type ShortcutsView, type SkillsView } from "../api/types";
import { textWidth, typeColors } from "./graphLayout";
import { WholeGraphCard } from "./WholeGraph";
import { errorText, formatTime, LoadError, Mono, relativeTime, useAdmin, useSession } from "./common";

const SECTIONS = [["devices", "接入设备"], ["kb", "知识库"], ["db", "数据表"], ["graph", "图谱"], ["shortcuts", "常用语与沉淀"], ["skills", "技能"], ["materials", "来源资料"], ["changes", "变更记录"], ["requests", "请求追踪"]];
const PROVIDERS: Record<string, string> = { keyword: "关键词", chroma: "向量（Chroma）", lancedb: "向量（LanceDB）" };
const FILE_KINDS: Record<string, string> = { docs: "资料", chunks: "分块", triplets: "三元组", tables: "数据", images: "图片" };
type GraphAround = NonNullable<GraphView["around"]>;

function fmtSize(bytes: number) {
  if (bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/** 审计、历史版本和待审队列的时间是 ISO 字符串，统一显示成本地时间。 */
function formatIso(value?: string | null) {
  if (!value) return "—";
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? value : formatTime(ms / 1000);
}

/** 把要上传的文件读成 base64（不带 data URL 前缀）。 */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? "").split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

const LAYER_OPTIONS = [{ value: "team", label: "团队共享" }, { value: "member", label: "仅管理员个人" }];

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
    {section === "changes" ? <ChangesSection base={base} /> : null}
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

const UPLOAD_BATCH = 50;
type UploadItem = { file: File; status: "waiting" | "uploading" | "done" | "error"; error?: string };

function KbSection({ base }: { base: string }) {
  const { message } = App.useApp();
  const view = useAdmin<KbView>(`view-kb-${base}`, `${base}/view/kb`, { retry: false });
  const data = view.data;
  const files = data ? [...data.documents].sort((a, b) => a.path.localeCompare(b.path)) : [];
  const refresh = () => void view.refetch();
  const [upload, setUpload] = useState<{ files: File[]; layer: "team" | "member"; project: string }>();
  const [queue, setQueue] = useState<UploadItem[]>();
  const [editing, setEditing] = useState<{ source: string; text: string; loading: boolean }>();
  const [versions, setVersions] = useState<{ source: string; loading: boolean; items: KbVersion[] }>();
  const [busy, setBusy] = useState(false);
  const runQueue = async (items: UploadItem[], layer: "team" | "member", project: string) => {
    setBusy(true);
    const next = items.map(item => ({ ...item }));
    for (let index = 0; index < next.length; index += 1) {
      if (next[index].status === "done") continue;
      next[index] = { ...next[index], status: "uploading", error: undefined };
      setQueue([...next]);
      try {
        const contentBase64 = await readBase64(next[index].file);
        await send("POST", `${base}/kb/upload`, { filename: next[index].file.name, contentBase64, layer, project: project.trim() });
        next[index] = { ...next[index], status: "done" };
      } catch (cause) {
        next[index] = { ...next[index], status: "error", error: errorText(cause, "上传失败") };
      }
      setQueue([...next]);
    }
    setBusy(false);
    refresh();
    const failed = next.filter(item => item.status === "error").length;
    if (failed) message.warning(`上传完成，${failed} 个失败，可重试`);
    else message.success(`已上传 ${next.length} 个文件`);
  };
  const closeUpload = () => { setUpload(undefined); setQueue(undefined); };
  const submitUpload = () => {
    if (!upload?.files.length) {
      message.warning("请先选择要上传的文件");
      return;
    }
    const items: UploadItem[] = upload.files.map(file => ({ file, status: "waiting" }));
    setQueue(items);
    void runQueue(items, upload.layer, upload.project);
  };
  const openEdit = async (source: string) => {
    setEditing({ source, text: "", loading: true });
    try {
      const detail = await api<KbDocumentDetail>(`${base}/kb/document?source=${encodeURIComponent(source)}`);
      setEditing({ source, text: detail.text, loading: false });
    } catch (cause) {
      message.error(errorText(cause, "读取文档失败"));
      setEditing(undefined);
    }
  };
  const saveEdit = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await send("POST", `${base}/kb/document/update`, { source: editing.source, text: editing.text });
      message.success("文档已保存");
      setEditing(undefined);
      refresh();
    } catch (cause) {
      message.error(errorText(cause, "保存失败"));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (source: string) => {
    try {
      await send("POST", `${base}/kb/document/delete`, { source });
      message.success("已删除文档，可在变更记录里恢复");
      refresh();
    } catch (cause) {
      message.error(errorText(cause, "删除失败"));
    }
  };
  const openVersions = async (source: string) => {
    setVersions({ source, loading: true, items: [] });
    try {
      const result = await api<KbVersionsView>(`${base}/kb/versions?source=${encodeURIComponent(source)}`);
      setVersions({ source, loading: false, items: result.versions });
    } catch (cause) {
      message.error(errorText(cause, "读取历史失败"));
      setVersions(undefined);
    }
  };
  const undoVersion = async (version: KbVersion) => {
    try {
      await send("POST", `${base}/audit/undo`, { auditId: version.id });
      message.success("已撤销这一步，文档回到之前的样子");
      setVersions(undefined);
      refresh();
    } catch (cause) {
      message.error(errorText(cause, "撤销失败"));
    }
  };
  return <>
    <Problem error={view.error} onRetry={refresh} />
    {data && <>
      <div className="view-stats">
        <Statistic title="文档" value={data.documentCount} />
        <Statistic title="分块" value={data.chunks ?? "—"} />
        <Statistic title="索引" value={PROVIDERS[data.provider] || "未建索引"} />
      </div>
      <div className="panel-toolbar">
        <Button size="small" type="primary" onClick={() => { setQueue(undefined); setUpload({ files: [], layer: "team", project: "" }); }}>上传文档</Button>
      </div>
      {data.reason ? <Alert type={data.available ? "info" : "warning"} showIcon message={data.reason} style={{ margin: "0 16px 12px" }} /> : null}
      <Table<KbView["documents"][number]> rowKey="path" size="small" pagination={files.length > 20 ? { pageSize: 20, hideOnSinglePage: true } : false}
        dataSource={files} locale={{ emptyText: <Empty description="资料目录里还没有文件" /> }}
        columns={[
          { title: "类别", dataIndex: "kind", width: 90, render: (kind: string) => <Tag bordered={false}>{FILE_KINDS[kind] || kind}</Tag> },
          { title: "路径", dataIndex: "path", render: (path: string) => <Mono>{path}</Mono> },
          { title: "大小", dataIndex: "size", width: 100, align: "right", render: (size: number) => fmtSize(size) },
          { title: "操作", key: "actions", width: 190, render: (_, row) => <Space size={4}>
            <Button type="link" size="small" onClick={() => void openEdit(row.path)}>编辑</Button>
            <Button type="link" size="small" onClick={() => void openVersions(row.path)}>历史</Button>
            <Popconfirm title={`删除文档 ${row.path}？`} okText="删除" cancelText="取消" okButtonProps={{ danger: true }} onConfirm={() => void remove(row.path)}>
              <Button type="link" size="small" danger>删除</Button>
            </Popconfirm>
          </Space> },
        ]} />
      <Modal title="上传文档" open={!!upload} onCancel={closeUpload} width={620} destroyOnHidden
        footer={queue ? <Space>
          {queue.some(item => item.status === "error") ? <Button onClick={() => upload && void runQueue(queue, upload.layer, upload.project)} disabled={busy}>重试失败</Button> : null}
          <Button type="primary" onClick={closeUpload} disabled={busy}>{busy ? "上传中…" : "完成"}</Button>
        </Space> : <Space>
          <Button onClick={closeUpload}>取消</Button>
          <Button type="primary" onClick={submitUpload}>上传</Button>
        </Space>}>
        {upload && <>
          {queue ? <Table<UploadItem> rowKey={(_, index) => String(index)} size="small" pagination={false} dataSource={queue}
            columns={[
              { title: "文件", render: (_, item) => item.file.name },
              { title: "状态", width: 200, render: (_, item) => item.status === "done" ? <Tag color="success" bordered={false}>已上传</Tag>
                : item.status === "uploading" ? <Tag color="processing" bordered={false}>上传中</Tag>
                : item.status === "error" ? <Tag color="error" bordered={false} title={item.error}>失败</Tag>
                : <Tag bordered={false}>等待</Tag> },
              { title: "说明", render: (_, item) => item.status === "error" ? <Typography.Text type="danger">{item.error}</Typography.Text> : "" },
            ]} /> : <>
            <Upload.Dragger multiple showUploadList={false} accept=".txt,.md,.csv,.tsv,.json,.log,.pdf,.docx,.xlsx,.xlsm" beforeUpload={(_file, list) => {
              if (list.length > UPLOAD_BATCH) message.warning(`一次最多上传 ${UPLOAD_BATCH} 个文件，只取前 ${UPLOAD_BATCH} 个`);
              setUpload(current => current ? { ...current, files: list.slice(0, UPLOAD_BATCH) } : current);
              return false;
            }}>
              <p>点击或拖入文件，可一次选多个（文本、Markdown、PDF、Word、Excel，单个最大 20MB，最多 {UPLOAD_BATCH} 个）</p>
            </Upload.Dragger>
            {upload.files.length ? <ul style={{ marginTop: 8, paddingLeft: 18 }}>{upload.files.map(file => <li key={`${file.name}-${file.size}`}>{file.name} <Typography.Text type="secondary">{fmtSize(file.size)}</Typography.Text></li>)}</ul> : null}
            <Space wrap style={{ marginTop: 12 }}>
              <label className="field">归属库
                <Select size="small" value={upload.layer} style={{ width: 130 }} options={LAYER_OPTIONS}
                  onChange={layer => setUpload({ ...upload, layer })} />
              </label>
              <label className="field">项目
                <Input size="small" value={upload.project} placeholder="留空表示不归项目" onChange={event => setUpload({ ...upload, project: event.target.value })} />
              </label>
            </Space>
          </>}
        </>}
      </Modal>
      <Modal title={`编辑文档：${editing?.source ?? ""}`} open={!!editing} onCancel={() => setEditing(undefined)} onOk={() => void saveEdit()}
        okText="保存" cancelText="取消" confirmLoading={busy} width={720} destroyOnHidden>
        {editing ? <Input.TextArea rows={16} value={editing.text} disabled={editing.loading}
          placeholder={editing.loading ? "正在读取文档…" : ""} onChange={event => setEditing({ ...editing, text: event.target.value })} /> : null}
      </Modal>
      <Modal title={`变更历史：${versions?.source ?? ""}`} open={!!versions} onCancel={() => setVersions(undefined)} footer={null} width={720} destroyOnHidden>
        {versions ? <Table<KbVersion> rowKey="id" size="small" loading={versions.loading} pagination={false} dataSource={versions.items}
          locale={{ emptyText: <Empty description="这份文档还没有变更记录" /> }}
          columns={[
            { title: "时间", dataIndex: "at", width: 180, render: (value: string) => formatIso(value) },
            { title: "动作", dataIndex: "action", width: 120, render: (action: string) => <Tag bordered={false}>{action}</Tag> },
            { title: "操作人", dataIndex: "operator", width: 100 },
            { title: "内容", key: "preview", render: (_, row) => <span title={row.preview}>{row.chars != null ? `${row.chars} 字` : ""} {row.preview}</span> },
            { title: "", key: "actions", width: 130, render: (_, row) => row.undoable
              ? <Popconfirm title="撤销这一步？文档会回到这一步之前的样子" okText="撤销" cancelText="取消" onConfirm={() => void undoVersion(row)}>
                  <Button type="link" size="small" danger>撤销这一步</Button>
                </Popconfirm>
              : row.undone ? <Typography.Text type="secondary">已撤销</Typography.Text> : null },
          ]} /> : null}
      </Modal>
    </>}
  </>;
}

function DbSection({ base }: { base: string }) {
  const { message } = App.useApp();
  const view = useAdmin<DbView>(`view-db-${base}`, `${base}/view/db`, { retry: false });
  const data = view.data;
  const [upload, setUpload] = useState<{ file?: File; table: string; ifExists: "append" | "replace" | "fail"; layer: "team" | "member" }>();
  const [busy, setBusy] = useState(false);
  const refresh = () => void view.refetch();
  const submitUpload = async () => {
    if (!upload?.file) {
      message.warning("请先选择要上传的文件");
      return;
    }
    setBusy(true);
    try {
      const contentBase64 = await readBase64(upload.file);
      const result = await send<{ imported: number; tables: { table: string }[]; truncated?: boolean }>("POST", `${base}/db/upload`, {
        filename: upload.file.name, contentBase64, table: upload.table.trim(), if_exists: upload.ifExists, layer: upload.layer,
      });
      const names = (result.tables || []).map(item => item.table).join("、");
      message.success(`已导入 ${result.imported} 行${names ? `（${names}）` : ""}${result.truncated ? "，超出上限的部分已截断" : ""}`);
      setUpload(undefined);
      refresh();
    } catch (cause) {
      message.error(errorText(cause, "上传失败"));
    } finally {
      setBusy(false);
    }
  };
  const removeTable = async (table: string) => {
    try {
      await send("POST", `${base}/db/table/delete`, { table });
      message.success("已删除数据表");
      refresh();
    } catch (cause) {
      message.error(errorText(cause, "删除失败"));
    }
  };
  return <>
    <Problem error={view.error} onRetry={refresh} />
    <div className="panel-toolbar">
      <Button size="small" type="primary" onClick={() => setUpload({ table: "", ifExists: "append", layer: "team" })}>上传数据表</Button>
    </div>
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
        label: <Space><Mono>{item.name}</Mono><Typography.Text type="secondary">{item.rows === null ? "行数读不到" : `${item.rows} 行`}</Typography.Text>
          <Popconfirm title={`删除数据表 ${item.name}？`} okText="删除" cancelText="取消" okButtonProps={{ danger: true }} onConfirm={() => void removeTable(item.name)}>
            <Button type="link" size="small" danger onClick={event => event.stopPropagation()}>删除表</Button>
          </Popconfirm></Space>,
        children: <div>
          <Table<DbView["tables"][number]["columns"][number]> rowKey="name" size="small" pagination={false} dataSource={item.columns}
            columns={[
              { title: "列", dataIndex: "name", render: (name: string) => <Mono>{name}</Mono> },
              { title: "类型", dataIndex: "type", width: 140, render: (type: string) => type || "—" },
              { title: "可空", dataIndex: "nullable", width: 80, render: (nullable: boolean) => nullable ? "是" : "否" },
              { title: "主键", dataIndex: "primary", width: 80, render: (primary: boolean) => primary ? "是" : "" },
            ]} />
          <DbTableRows base={base} table={item.name} columns={item.columns.map(column => column.name)} />
        </div>,
      }))} />
    </>}
    <Modal title="上传数据表" open={!!upload} onCancel={() => setUpload(undefined)} onOk={() => void submitUpload()} okText="上传"
      cancelText="取消" confirmLoading={busy} destroyOnHidden>
      {upload && <>
        <Upload.Dragger maxCount={1} accept=".csv,.tsv,.xlsx,.xlsm" beforeUpload={file => {
          setUpload(current => current ? { ...current, file } : current);
          return false;
        }} onRemove={() => setUpload(current => current ? { ...current, file: undefined } : current)}>
          <p>点击或拖入 CSV、TSV 或 Excel 文件（最大 20MB）</p>
        </Upload.Dragger>
        <Space wrap style={{ marginTop: 12 }}>
          <label className="field">表名
            <Input size="small" value={upload.table} placeholder="留空用文件名" onChange={event => setUpload({ ...upload, table: event.target.value })} />
          </label>
          <label className="field">表已存在时
            <Select size="small" value={upload.ifExists} style={{ width: 110 }} onChange={ifExists => setUpload({ ...upload, ifExists })}
              options={[{ value: "append", label: "追加" }, { value: "replace", label: "替换" }, { value: "fail", label: "报错" }]} />
          </label>
          <label className="field">归属库
            <Select size="small" value={upload.layer} style={{ width: 130 }} options={LAYER_OPTIONS}
              onChange={layer => setUpload({ ...upload, layer })} />
          </label>
        </Space>
      </>}
    </Modal>
  </>;
}

/** 一张数据表里的行：可新增、编辑单元格、删除。 */
const ROWS_PAGE = 100;

function DbTableRows({ base, table, columns }: { base: string; table: string; columns: string[] }) {
  const { message } = App.useApp();
  const [offset, setOffset] = useState(0);
  const rows = useAdmin<DbRowsView>(`db-rows-${base}-${table}-${offset}`, `${base}/db/rows?table=${encodeURIComponent(table)}&limit=${ROWS_PAGE}&offset=${offset}`, { retry: false });
  const [editing, setEditing] = useState<{ rowid: number | null; values: Record<string, string> }>();
  const [busy, setBusy] = useState(false);
  const data = rows.data;
  const cols = data?.columns?.length ? data.columns : columns;
  const startAdd = () => setEditing({ rowid: null, values: Object.fromEntries(cols.map(column => [column, ""])) });
  const startEdit = (row: Record<string, unknown>) => setEditing({
    rowid: Number(row._rowid),
    values: Object.fromEntries(cols.map(column => [column, row[column] === null || row[column] === undefined ? "" : String(row[column])])),
  });
  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      if (editing.rowid === null) {
        await send("POST", `${base}/db/rows`, { table, action: "insert", records: [editing.values] });
        message.success("已新增一行");
      } else {
        await send("POST", `${base}/db/rows`, { table, action: "update", rowid: editing.rowid, values: editing.values });
        message.success("已保存");
      }
      setEditing(undefined);
      void rows.refetch();
    } catch (cause) {
      message.error(errorText(cause, "保存失败"));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (rowid: number) => {
    try {
      await send("POST", `${base}/db/rows`, { table, action: "delete", rowid });
      message.success("已删除一行");
      void rows.refetch();
    } catch (cause) {
      message.error(errorText(cause, "删除失败"));
    }
  };
  return <div style={{ marginTop: 12 }}>
    <Problem error={rows.error} onRetry={() => void rows.refetch()} />
    <Space style={{ marginBottom: 8 }}>
      <Button size="small" onClick={startAdd}>新增行</Button>
      {data ? <Typography.Text type="secondary">
        {data.rows.length ? `第 ${offset + 1}–${offset + data.rows.length} 行` : "没有行"}{data.truncated ? "（后面还有）" : ""}
      </Typography.Text> : null}
      <Button size="small" disabled={offset === 0 || rows.isFetching} onClick={() => setOffset(Math.max(0, offset - ROWS_PAGE))}>上一页</Button>
      <Button size="small" disabled={!data?.truncated || rows.isFetching} onClick={() => setOffset(offset + ROWS_PAGE)}>下一页</Button>
    </Space>
    {data ? <Table<Record<string, unknown>> rowKey={row => String(row._rowid)} size="small" pagination={false}
      dataSource={data.rows} loading={rows.isLoading} locale={{ emptyText: <Empty description="还没有数据行" /> }}
      columns={[
        ...cols.map(column => ({ title: column, dataIndex: column, render: (value: unknown) => value === null || value === undefined ? "" : String(value) })),
        { title: "操作", key: "actions", width: 110, render: (_: unknown, row: Record<string, unknown>) => <Space size={4}>
          <Button type="link" size="small" onClick={() => startEdit(row)}>编辑</Button>
          <Popconfirm title="删除这一行？" okText="删除" cancelText="取消" okButtonProps={{ danger: true }} onConfirm={() => void remove(Number(row._rowid))}>
            <Button type="link" size="small" danger>删除</Button>
          </Popconfirm>
        </Space> },
      ]} /> : null}
    <Modal title={editing?.rowid === null ? `新增一行：${table}` : `编辑第 ${editing?.rowid ?? ""} 行`} open={!!editing}
      onCancel={() => setEditing(undefined)} onOk={() => void save()} okText="保存" cancelText="取消" confirmLoading={busy} destroyOnHidden>
      {editing ? <Space direction="vertical" style={{ width: "100%" }}>
        {cols.map(column => <label key={column} className="field" style={{ width: "100%" }}>{column}
          <Input value={editing.values[column] ?? ""} onChange={event => setEditing({ ...editing, values: { ...editing.values, [column]: event.target.value } })} />
        </label>)}
      </Space> : null}
    </Modal>
  </div>;
}

  function GraphSection({ base }: { base: string }) {
    const { message } = App.useApp();
    const [query, setQuery] = useState({ q: "", entity: "" });
    // 全图收起没收起记在这里：下面那一块在搜索、选实体时会整块重建，记在面板自己身上会一选实体就展开。
    const [folded, setFolded] = useState(false);
    const [adding, setAdding] = useState<{ subject: string; relation: string; object: string }>();
    const [merging, setMerging] = useState<{ source: string; target: string }>();
    const [busy, setBusy] = useState(false);
    const [origin, setOrigin] = useState<"all" | "extracted" | "manual">("all");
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
  const refresh = () => { void view.refetch(); void whole.refetch(); };
  const addTriple = async () => {
    if (!adding) return;
    if (!adding.subject.trim() || !adding.relation.trim() || !adding.object.trim()) {
      message.warning("请填写主体、关系和客体");
      return;
    }
    setBusy(true);
    try {
      const result = await send<{ upserted?: number }>("POST", `${base}/graph/triples`,
        { triples: [{ subject: adding.subject.trim(), relation: adding.relation.trim(), object: adding.object.trim() }] });
      message.success(`已写入 ${result.upserted ?? 1} 条关系`);
      setAdding(undefined);
      refresh();
    } catch (cause) {
      message.error(errorText(cause, "写入失败"));
    } finally {
      setBusy(false);
    }
  };
  const deleteTriple = async (memoryId: string) => {
    try {
      await send("POST", `${base}/graph/triples/delete`, { memoryId });
      message.success("已删除关系");
      refresh();
    } catch (cause) {
      message.error(errorText(cause, "删除失败"));
    }
  };
  const deleteEntity = async (entity: string) => {
    try {
      await send("POST", `${base}/graph/entity/delete`, { entity });
      message.success(`已删除实体 ${entity} 的关系`);
      setQuery({ q: query.q, entity: "" });
      refresh();
    } catch (cause) {
      message.error(errorText(cause, "删除失败"));
    }
  };
  const mergeEntity = async () => {
    if (!merging) return;
    const source = merging.source.trim(), target = merging.target.trim();
    if (!source || !target) {
      message.warning("请填写要合并的两个实体");
      return;
    }
    if (source === target) {
      message.warning("不能把实体合并到自己");
      return;
    }
    setBusy(true);
    try {
      const result = await send<{ moved?: number }>("POST", `${base}/graph/entity/merge`, { source, target });
      message.success(`已把 ${source} 并入 ${target}，移动 ${result.moved ?? 0} 条关系`);
      setMerging(undefined);
      setQuery({ q: query.q, entity: target });
      refresh();
    } catch (cause) {
      message.error(errorText(cause, "合并失败"));
    } finally {
      setBusy(false);
    }
  };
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
        <Button size="small" type="primary" onClick={() => setAdding({ subject: "", relation: "", object: "" })}>新增关系</Button>
        <Button size="small" onClick={() => setMerging({ source: query.entity, target: "" })}>合并实体</Button>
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
      {data.extractStats?.length ? <div style={{ margin: "0 16px 12px" }}>
        <Typography.Title level={5} style={{ margin: "8px 0" }}>抽取质量 <Typography.Text type="secondary">按来源文档统计，用来调整置信度下限和关系白名单</Typography.Text></Typography.Title>
        <Table<GraphExtractStat> rowKey="source" size="small" pagination={data.extractStats.length > 10 ? { pageSize: 10 } : false}
          dataSource={data.extractStats}
          columns={[
            { title: "来源", dataIndex: "source" },
            { title: "抽取", dataIndex: "total", width: 70 },
            { title: "生效", dataIndex: "active", width: 70 },
            { title: "已归档", width: 150, render: (_, row) => row.archived ? `${row.archived}（撤回 ${row.withdrawn} / 手工 ${row.manual}）` : "0" },
            { title: "被召回", width: 120, render: (_, row) => row.recalls ? `${row.recalled} 条 / ${row.recalls} 次` : "0" },
            { title: "平均置信度", dataIndex: "confidence", width: 110 },
          ]} />
      </div> : null}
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
        <Space style={{ margin: "0 16px" }}>
          <Typography.Title level={5} style={{ margin: 0 }}>{data.around.center.label} 的邻居 <Typography.Text type="secondary">{data.around.edges.length} 条关系</Typography.Text></Typography.Title>
          <Segmented size="small" value={origin} onChange={value => setOrigin(value as typeof origin)}
            options={[{ value: "all", label: "全部" }, { value: "extracted", label: "抽取" }, { value: "manual", label: "手工" }]} />
          <Popconfirm title={`删除实体 ${data.around.center.label} 的全部关系？`} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}
            onConfirm={() => void deleteEntity(data.around!.center.id)}>
            <Button size="small" danger>删除实体</Button>
          </Popconfirm>
        </Space>
        <NeighborGraph around={data.around} />
        <Table<GraphEdge> rowKey={(_, index) => String(index)} size="small" pagination={false}
          dataSource={data.around.edges.filter(edge => origin === "all" || (origin === "extracted" ? edge.extracted : !edge.extracted))}
          columns={[
            { title: "方向", dataIndex: "direction", width: 90, render: (direction: string) => direction === "out" ? "指出去" : "指进来" },
            { title: "关系", dataIndex: "relation", width: 160 },
            { title: "对方", render: (_, edge) => edge.source === data.around!.center.id ? edge.target : edge.source },
            { title: "来源", key: "origin", width: 200, render: (_, edge) => edge.extracted
              ? <Space size={4}><Tag color="blue" bordered={false}>抽取</Tag><Typography.Text type="secondary">{edge.graphSource || "资料"}</Typography.Text></Space>
              : <Tag bordered={false}>手工</Tag> },
            { title: "权重", dataIndex: "weight", width: 80 },
            { title: "操作", key: "actions", width: 80, render: (_, edge) => edge.memoryId
              ? <Popconfirm title="删除这条关系？" okText="删除" cancelText="取消" okButtonProps={{ danger: true }} onConfirm={() => void deleteTriple(edge.memoryId!)}>
                  <Button type="link" size="small" danger>删除</Button>
                </Popconfirm>
              : <Typography.Text type="secondary">—</Typography.Text> },
          ]} />
      </div> : null}
      <Modal title="新增关系" open={!!adding} onCancel={() => setAdding(undefined)} onOk={() => void addTriple()} okText="写入"
        cancelText="取消" confirmLoading={busy} destroyOnHidden>
        {adding ? <Space direction="vertical" style={{ width: "100%" }}>
          <label className="field" style={{ width: "100%" }}>主体<Input value={adding.subject} placeholder="例如：张三" onChange={event => setAdding({ ...adding, subject: event.target.value })} /></label>
          <label className="field" style={{ width: "100%" }}>关系<Input value={adding.relation} placeholder="例如：负责" onChange={event => setAdding({ ...adding, relation: event.target.value })} /></label>
          <label className="field" style={{ width: "100%" }}>客体<Input value={adding.object} placeholder="例如：海星计划验收" onChange={event => setAdding({ ...adding, object: event.target.value })} /></label>
        </Space> : null}
      </Modal>
      <Modal title="合并实体" open={!!merging} onCancel={() => setMerging(undefined)} onOk={() => void mergeEntity()} okText="合并"
        cancelText="取消" confirmLoading={busy} destroyOnHidden>
        {merging ? <Space direction="vertical" style={{ width: "100%" }}>
          <Typography.Text type="secondary">把“并入实体”的所有关系改到“保留实体”上，旧关系归档；可在变更记录里撤销。</Typography.Text>
          <label className="field" style={{ width: "100%" }}>并入实体（将被替换）<Input value={merging.source} placeholder="例如：老张三" onChange={event => setMerging({ ...merging, source: event.target.value })} /></label>
          <label className="field" style={{ width: "100%" }}>保留实体（关系改到它上面）<Input value={merging.target} placeholder="例如：张三" onChange={event => setMerging({ ...merging, target: event.target.value })} /></label>
        </Space> : null}
      </Modal>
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

const AUDIT_ACTION: Record<string, string> = {
  kb_upload: "上传文档", kb_update: "更新文档", kb_delete: "删除文档",
  db_upload: "上传数据表", db_row_insert: "新增数据行", db_row_update: "编辑数据行", db_row_delete: "删除数据行",
  db_table_delete: "删除数据表", graph_upsert: "写入关系", graph_delete: "删除关系", graph_entity_delete: "删除实体",
  graph_merge: "合并实体", kb_reject_pending: "驳回文档", db_reject_pending: "驳回数据表",
};

/** 变更记录：待审资料、资料变更审计（可撤销）、回收站（可恢复）。 */
function ChangesSection({ base }: { base: string }) {
  const { message } = App.useApp();
  const client = useQueryClient();
  const pending = useAdmin<PendingMaterialsView>(`view-pending-${base}`, `${base}/materials/pending`, { retry: false });
  const audit = useAdmin<MaterialAuditView>(`view-audit-${base}`, `${base}/audit?limit=100`, { retry: false });
  const recycle = useAdmin<RecycleView>(`view-recycle-${base}`, `${base}/recycle`, { retry: false });
  const [rejecting, setRejecting] = useState<{ id: number; reason: string }>();
  const [busy, setBusy] = useState(false);
  const refresh = () => {
    void pending.refetch(); void audit.refetch(); void recycle.refetch();
    void client.invalidateQueries({ predicate: ({ queryKey }) => typeof queryKey[1] === "string" && queryKey[1].startsWith(`${base}/view/`) });
  };
  const decide = async (id: number, approve: boolean, reason = "") => {
    try {
      await send("POST", `${base}/materials/${approve ? "approve" : "reject"}`, approve ? { id } : { id, reason });
      message.success(approve ? "已通过并导入" : "已驳回");
      setRejecting(undefined);
      refresh();
    } catch (cause) {
      message.error(errorText(cause, approve ? "通过失败" : "驳回失败"));
    }
  };
  const undo = async (auditId: number, label: string) => {
    setBusy(true);
    try {
      await send("POST", `${base}/audit/undo`, { auditId });
      message.success(`已撤销：${label}`);
      refresh();
    } catch (cause) {
      message.error(errorText(cause, "撤销失败"));
    } finally {
      setBusy(false);
    }
  };
  const pendingItems = pending.data?.items ?? [];
  const auditItems = audit.data?.items ?? [];
  const recycleItems = recycle.data?.items ?? [];
  return <div style={{ padding: "0 8px" }}>
    <Problem error={pending.error || audit.error || recycle.error} onRetry={refresh} />
    <Typography.Title level={5} style={{ margin: "12px 8px 8px" }}>待审资料 <Typography.Text type="secondary">库开启“资料审核”后，非管理员的上传先到这里</Typography.Text></Typography.Title>
    <Table<PendingMaterial> rowKey="id" size="small" loading={pending.isLoading} dataSource={pendingItems} pagination={false}
      locale={{ emptyText: <Empty description="没有待审的资料" /> }}
      columns={[
        { title: "类型", dataIndex: "kind", width: 80, render: (kind: string) => <Tag bordered={false}>{kind === "kb" ? "文档" : "数据表"}</Tag> },
        { title: "文件", dataIndex: "filename", render: (name: string) => <Mono>{name}</Mono> },
        { title: "上传人", dataIndex: "person", width: 120 },
        { title: "时间", dataIndex: "at", width: 180, render: (value: string) => formatIso(value) },
        { title: "操作", key: "actions", width: 140, render: (_, row) => <Space size={0}>
          <Popconfirm title={`通过并导入 ${row.filename}？`} okText="通过" cancelText="取消" onConfirm={() => void decide(row.id, true)}>
            <Button type="link" size="small">通过</Button>
          </Popconfirm>
          <Button type="link" size="small" danger onClick={() => setRejecting({ id: row.id, reason: "" })}>驳回</Button>
        </Space> },
      ]} />
    <Typography.Title level={5} style={{ margin: "20px 8px 8px" }}>回收站 <Typography.Text type="secondary">最近删除的文档和整张表，恢复后重新可检索</Typography.Text></Typography.Title>
    <Table<RecycleView["items"][number]> rowKey="id" size="small" loading={recycle.isLoading} dataSource={recycleItems} pagination={false}
      locale={{ emptyText: <Empty description="回收站是空的" /> }}
      columns={[
        { title: "类型", dataIndex: "kind", width: 80, render: (kind: string) => <Tag bordered={false}>{kind === "kb" ? "文档" : "数据表"}</Tag> },
        { title: "名称", dataIndex: "name", render: (name: string) => <Mono>{name}</Mono> },
        { title: "内容", key: "size", width: 120, render: (_, row) => row.kind === "kb" ? `${row.chars ?? 0} 字` : `${row.rows ?? 0} 行` },
        { title: "删除人", dataIndex: "operator", width: 100 },
        { title: "时间", dataIndex: "at", width: 180, render: (value: string) => formatIso(value) },
        { title: "操作", key: "actions", width: 100, render: (_, row) => <Button type="link" size="small" disabled={busy} onClick={() => void undo(row.id, row.name)}>恢复</Button> },
      ]} />
    <Typography.Title level={5} style={{ margin: "20px 8px 8px" }}>资料变更记录 <Typography.Text type="secondary">上传、编辑、删除和撤销都有记录，可撤销的会保存写入前快照</Typography.Text></Typography.Title>
    <Table<MaterialAuditView["items"][number]> rowKey="id" size="small" loading={audit.isLoading} dataSource={auditItems} pagination={auditItems.length > 20 ? { pageSize: 20, hideOnSinglePage: true } : false}
      locale={{ emptyText: <Empty description="还没有资料变更" /> }}
      columns={[
        { title: "#", dataIndex: "id", width: 60 },
        { title: "时间", dataIndex: "at", width: 180, render: (value: string) => formatIso(value) },
        { title: "操作人", dataIndex: "operator", width: 100 },
        { title: "动作", dataIndex: "action", width: 140, render: (action: string) => <Tag bordered={false}>{AUDIT_ACTION[action] || (action.startsWith("undo_") ? "撤销" : action)}</Tag> },
        { title: "对象", dataIndex: "target", render: (target: string) => <Mono>{target}</Mono> },
        { title: "操作", key: "actions", width: 100, render: (_, row) => row.undoable
          ? <Popconfirm title={`撤销：${AUDIT_ACTION[row.action] || row.action} ${row.target}？`} okText="撤销" cancelText="取消" okButtonProps={{ danger: true }}
              onConfirm={() => void undo(row.id, `${AUDIT_ACTION[row.action] || row.action} ${row.target}`)}>
              <Button type="link" size="small" danger disabled={busy}>撤销</Button>
            </Popconfirm>
          : row.undone ? <Typography.Text type="secondary">已撤销</Typography.Text> : <Typography.Text type="secondary">—</Typography.Text> },
      ]} />
    <Modal title="驳回待审资料" open={!!rejecting} onCancel={() => setRejecting(undefined)} onOk={() => rejecting && void decide(rejecting.id, false, rejecting.reason)}
      okText="驳回" okButtonProps={{ danger: true }} cancelText="取消" destroyOnHidden>
      {rejecting ? <label className="field" style={{ width: "100%" }}>原因（可选）
        <Input value={rejecting.reason} placeholder="例如：来源不明" onChange={event => setRejecting({ ...rejecting, reason: event.target.value })} />
      </label> : null}
    </Modal>
  </div>;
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
