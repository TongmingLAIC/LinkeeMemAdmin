import { useState } from "react";
import { Empty, Input, Select, Table, Tag } from "antd";
import type { AuditEntry, Overview } from "../api/types";
import { formatTime, LoadError, Mono, Page, PageHeader, relativeTime, useAdmin } from "../components/common";

const privateAction = "管理员读取私有记忆";
const actionColors: Record<string, string> = {
  签发令牌: "blue", 吊销令牌: "red", 授权阅读: "green", 取消授权: "orange", 通过经验: "purple",
};

export function AuditPage() {
  const audit = useAdmin<{ items: AuditEntry[] }>("audit", "/api/audit?limit=500");
  const [search, setSearch] = useState(""), [action, setAction] = useState<string>();
  const overview = useAdmin<Overview>("overview", "/api/overview", { retry: false }).data;
  const showPrivate = overview?.engine?.mode === "enterprise" && overview.engine.projectControls;
  const workspaces = overview?.workspaces ?? [];
  const [team, setTeam] = useState<string>();
  const workspace = team ?? workspaces[0]?.name ?? "";
  const privateView = !!showPrivate && action === privateAction;
  const reads = useAdmin<{ items: AuditEntry[] }>("private-audit",
    "/api/workspaces/" + encodeURIComponent(workspace) + "/private-audit",
    { enabled: privateView && !!workspace, retry: false });
  const source = privateView ? reads : audit;
  const all = source.data?.items ?? [];
  const actions = [...new Set((audit.data?.items ?? []).map(item => item.action))];
  if (showPrivate) actions.push(privateAction);
  const needle = search.trim().toLowerCase();
  const rows = all.filter(item => (!action || item.action === action) && (!needle || `${item.operator} ${item.detail}`.toLowerCase().includes(needle)));

  return <Page>
    <PageHeader title="操作记录" description={privateView ? "所选团队最近 200 次管理员读取私有记忆的记录。" : "平台管理员在这里做过的每一次修改，最近 500 条。"} />
    <LoadError error={source.error} onRetry={() => void source.refetch()} />
    <div className="panel">
      <div className="panel-toolbar">
        <Input.Search allowClear placeholder="搜索操作人或内容" style={{ width: 240 }} onChange={event => setSearch(event.target.value)} />
        <Select allowClear placeholder="全部操作" style={{ width: 220 }} value={action} onChange={setAction} options={actions.map(value => ({ value, label: value }))} />
        {privateView && <Select placeholder="选择团队" style={{ width: 200 }} value={workspace || undefined}
          onChange={setTeam} options={workspaces.map(row => ({ value: row.name, label: row.title || row.name }))} />}
      </div>
      <Table<AuditEntry> rowKey={(row, index) => `${row.created_at}-${index}`} loading={source.isLoading} dataSource={rows}
        pagination={{ pageSize: 30, hideOnSinglePage: true, showSizeChanger: false }}
        locale={{ emptyText: <Empty description="还没有操作" /> }}
        columns={[
          { title: "时间", dataIndex: "created_at", width: 180, render: (value: number) => <span title={relativeTime(value)}>{formatTime(value)}</span> },
          { title: "操作人", dataIndex: "operator", width: 130 },
          { title: "操作", dataIndex: "action", width: 120, render: (value: string) => <Tag color={actionColors[value] ?? "default"} bordered={false}>{value}</Tag> },
          { title: "内容", dataIndex: "detail", render: (value: string) => <Mono>{value}</Mono> },
        ]} />
    </div>
  </Page>;
}
