import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App, Button, Card, Col, DatePicker, Drawer, Input, Popconfirm, Row, Select, Space, Statistic, Table, Tag, Typography } from "antd";
import { send } from "../api/client";
import { KINDS, type ConflictDetail, type GovernanceProposal, type ProposalList } from "../api/types";
import { errorText, formatTime, LoadError, useAdmin, useSession } from "../components/common";

const statuses = { open: "待处理", applied: "已执行", dismissed: "已忽略" };
const kinds = { duplicate: "完全重复", near_duplicate: "近似重复", conflict: "冲突", fold: "折叠原话",
  supersede: "替换", event_merge: "合并事件", review: "复核" };
const detectors = { write: "写入时", tidy_rule: "整理规则", tidy_model: "模型判断" };
function choices(labels: Record<string, string>) { return Object.entries(labels).map(([value, label]) => ({ value, label })); }

type Scope = { project?: string; between?: string[] };
function ScopeFields({ side, value, onChange }: { side: string; value: Scope; onChange: (value: Scope) => void }) {
  return <Space wrap>
    <Input aria-label={side + "项目"} placeholder={side + "项目"} value={value.project ?? ""}
      onChange={e => onChange({ ...value, project: e.target.value || undefined })} />
    <DatePicker.RangePicker placeholder={[side + "起始日", side + "截止日"]} onChange={range => {
      onChange({ ...value, between: range?.[0] && range[1] ? [range[0].startOf("day").toISOString(), range[1].endOf("day").toISOString()] : undefined });
    }} />
  </Space>;
}
function ConflictDrawer({ base, id, onClose, after }: { base: string; id: string; onClose: () => void; after: () => void }) {
  const detail = useAdmin<ConflictDetail>("conflict", base + "/conflict?id=" + encodeURIComponent(id), { retry: false });
  const { message } = App.useApp();
  const [action, setAction] = useState("pick");
  const [winner, setWinner] = useState<string>();
  const [content, setContent] = useState("");
  const [to, setTo] = useState("");
  const [a, setA] = useState<Scope>({});
  const [b, setB] = useState<Scope>({});
  const record = detail.data;
  const targets = record?.items ?? [];
  const verdict: Record<string, unknown> = { id, action };
  let ready = true;
  if (action === "pick") { verdict.winner = winner; ready = !!winner; }
  if (action === "merge") { verdict.content = content.trim(); ready = !!content.trim(); }
  if (action === "assign") { verdict.to = to.trim(); ready = !!to.trim(); }
  if (action === "scope") { verdict.scopes = { a, b }; ready = !!(a.project || a.between) && !!(b.project || b.between); }
  const save = useMutation({
    mutationFn: () => send("POST", base + "/conflicts/" + (action === "dismiss" ? "dismiss" : "resolve"), action === "dismiss" ? { id } : verdict),
    onSuccess: () => { void message.success("已提交裁决"); after(); onClose(); },
    onError: error => void message.error(errorText(error, "裁决失败")),
  });
  return <Drawer title="冲突详情" width={900} open onClose={onClose}>
    <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
    {record && <Space direction="vertical" style={{ width: "100%" }}>
      <Typography.Paragraph>{record.reason}</Typography.Paragraph>
      <Row gutter={[12, 12]}>{targets.map((item, index) => <Col xs={24} md={12} key={item.id}><Card title={index === 0 ? "条目 A" : "条目 B"}>
        <Typography.Paragraph>{item.content}</Typography.Paragraph>
        <p>{item.person} · {item.layer === "team" ? "团队层" : "个人层"} · {item.project || "公共项目"}</p>
        <p>发生时间　{formatTime(item.occurredAt)}</p><p>来源　{item.origin}</p>
        <p>支持人数　{item.support}　召回次数　{item.recallCount}</p>
        {item.evidence?.map((e, i) => <details key={e.source_kind + e.source_ref + i}>
          <summary>{e.source_kind} · {e.source_ref}</summary><p>{e.text || "来源未提供可见原文"}</p>
        </details>)}
      </Card></Col>)}</Row>
      {record.payload?.suggestion && <p>建议保留 {record.payload.suggestion.winner}。{record.payload.suggestion.reason}</p>}
      {record.status === "open" && <>
        <Select aria-label="裁决方式" style={{ width: 180 }} value={action} onChange={setAction}
          options={choices({ pick: "保留一条", merge: "合并内容", scope: "划分适用范围", dismiss: "忽略冲突", assign: "转给项目负责人" })} />
        {action === "pick" && <Select aria-label="保留的条目" placeholder="选择保留的条目" style={{ minWidth: 250 }}
          value={winner} onChange={setWinner} options={targets.map(r => ({ value: r.id, label: r.content }))} />}
        {action === "merge" && <Input.TextArea aria-label="合并后的正文" placeholder="合并后的正文" value={content} onChange={e => setContent(e.target.value)} />}
        {action === "scope" && <><ScopeFields side="条目 A" value={a} onChange={setA} /><ScopeFields side="条目 B" value={b} onChange={setB} /></>}
        {action === "assign" && <Input aria-label="项目负责人的人员标识" placeholder="项目负责人的人员标识" value={to} onChange={e => setTo(e.target.value)} />}
        <Popconfirm title="确认按此方式处理冲突？" okText="确认裁决" cancelText="取消" onConfirm={() => save.mutate()}>
          <Button type="primary" disabled={!ready || save.isPending}>提交裁决</Button>
        </Popconfirm>
      </>}
    </Space>}
  </Drawer>;
}

export function GovernancePage({ base, conflicts = false }: { base: string; conflicts?: boolean }) {
  const { message } = App.useApp();
  const client = useQueryClient();
  const user = useSession()?.user.username;
  const [filters, setFilters] = useState<Record<string, string>>({ status: "open" });
  const [cursors, setCursors] = useState<string[]>([]);
  const [detail, setDetail] = useState<string>();
  function filter(key: string, value?: string) {
    const next = { ...filters };
    if (value) next[key] = value; else delete next[key];
    setFilters(next); setCursors([]);
  }
  const query = new URLSearchParams(filters);
  if (cursors.length) query.set("cursor", cursors[cursors.length - 1]);
  const resource = conflicts ? "conflicts" : "tidy/proposals";
  const list = useAdmin<ProposalList>("governance", base + "/" + resource + "?" + query, { retry: false });
  const stats = useAdmin<{groups: { project: string; open: number; overdue: number }[]}>("governance", base + "/conflicts/stats", { enabled: conflicts, retry: false });
  const state = useAdmin<{running: boolean; enabled?: boolean; lastRun?: number}>("governance", base + "/tidy/status", { enabled: !conflicts, retry: false });
  function refresh() { void client.invalidateQueries({ queryKey: [user, "governance"] }); }
  const write = useMutation({
    mutationFn: ({ path, body }: { path: string; body: Record<string, string> }) => send("POST", base + "/" + path, body),
    onSuccess: () => { void message.success("已提交"); refresh(); },
    onError: error => void message.error(errorText(error, "处理失败")),
  });
  function action(label: string, path: string, body: Record<string, string>) {
    return <Popconfirm title={label + "？"} okText="确认" cancelText="取消" onConfirm={() => write.mutate({ path, body })}>
      <Button size="small" disabled={write.isPending}>{label}</Button></Popconfirm>;
  }
  const rows = list.data?.items ?? [];
  return <Space direction="vertical" style={{ width: "100%" }}>
    <LoadError error={list.error || stats.error || state.error} onRetry={refresh} />
    {conflicts ? <Row gutter={[12, 12]}>{stats.data?.groups.map(row => <Col key={row.project}><Card size="small">
      <Statistic title={row.project || "公共项目"} value={row.open} suffix="单待处理" />
      <Tag color={row.overdue ? "red" : undefined}>超过七天　{row.overdue}</Tag>
    </Card></Col>)}</Row> : <Space>
      <Tag>{state.data?.running ? "整理中" : "空闲"}</Tag>
      {state.data?.lastRun && <span>上次整理　{formatTime(state.data.lastRun)}</span>}
      <Button disabled={!state.data || state.data.running || write.isPending}
        onClick={() => write.mutate({ path: "tidy/run", body: {} })}>运行整理</Button>
    </Space>}
    <Space wrap>
      <Select aria-label="处理状态" value={filters.status} onChange={v => filter("status", v)} options={choices(statuses)} />
      <Select aria-label="类型" placeholder="全部类型" allowClear style={{ width: 130 }} options={conflicts ? KINDS.map(([value,label]) => ({value,label})) : choices(kinds)}
        onChange={v => filter("kind", v)} />
      <Input.Search aria-label="项目筛选" placeholder="项目" allowClear onSearch={v => filter("project", v.trim())} />
      <Select aria-label="层级" allowClear placeholder="全部层级" options={choices({ member: "个人层", team: "团队层" })} onChange={v => filter("layer", v)} />
      {conflicts && <>
        <Select aria-label="检测方式" allowClear placeholder="全部检测方式" options={choices(detectors)} onChange={v => filter("detector", v)} />
        <Select aria-label="排序" allowClear placeholder="排序" options={choices({ age: "等待最久", support: "支持人数最多" })} onChange={v => filter("sort", v)} />
      </>}
    </Space>
    <Table<GovernanceProposal> rowKey="id" size="small" loading={list.isFetching} dataSource={rows} pagination={false} columns={[
      { title: conflicts ? "冲突" : "建议", render: (_, row) => conflicts
        ? <Button type="link" onClick={() => setDetail(row.id)}>{row.reason || row.id}</Button> : row.reason },
      { title: "类型", dataIndex: "kind", render: k => kinds[k as keyof typeof kinds] ?? k },
      { title: "项目", dataIndex: "project" }, { title: "所属人", dataIndex: "person" },
      { title: "检测方式", dataIndex: "detector", render: value => detectors[value as keyof typeof detectors] ?? value },
      { title: "创建时间", dataIndex: "created_at", render: formatTime },
      { title: "操作", render: (_, row) => {
        if (row.status !== "open") return action("撤回处理", resource + "/undo", { id: row.id });
        if (conflicts) return <Button size="small" onClick={() => setDetail(row.id)}>查看详情</Button>;
        if (row.kind === "conflict") return <Button size="small" onClick={() => setDetail(row.id)}>裁决冲突</Button>;
        if (row.kind === "share") return "请在共享审批中处理";
        return <Space>{row.kind === "review"
          ? <>{action("保留条目", resource + "/apply", { id: row.id, action: "keep" })}{action("归档条目", resource + "/apply", { id: row.id, action: "archive" })}</>
          : action("执行建议", resource + "/apply", { id: row.id })}
          {action("忽略建议", resource + "/dismiss", { id: row.id })}</Space>;
      } },
    ]} />
    <Space><Button disabled={!cursors.length || list.isFetching} onClick={() => setCursors(cursors.slice(0,-1))}>上一页</Button>
      <Button disabled={!list.data?.cursor || list.isFetching} onClick={() => { if (list.data?.cursor) setCursors([...cursors,list.data.cursor]); }}>下一页</Button></Space>
    {detail && <ConflictDrawer key={detail} base={base} id={detail} onClose={() => setDetail(undefined)} after={refresh} />}
  </Space>;
}
