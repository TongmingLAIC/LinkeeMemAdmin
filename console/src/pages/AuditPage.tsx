import { useState } from "react";
import { Empty, Input, Select, Table, Tag } from "antd";
import type { AuditEntry } from "../api/types";
import { formatTime, LoadError, Mono, Page, PageHeader, relativeTime, useAdmin } from "../components/common";

const actionColors: Record<string, string> = {
  签发令牌: "blue", 吊销令牌: "red", 授权阅读: "green", 取消授权: "orange", 通过经验: "purple",
};

export function AuditPage() {
  const audit = useAdmin<{ items: AuditEntry[] }>("audit", "/api/audit?limit=500");
  const [search, setSearch] = useState(""), [action, setAction] = useState<string>();
  const all = audit.data?.items ?? [];
  const actions = [...new Set(all.map(item => item.action))];
  const needle = search.trim().toLowerCase();
  const rows = all.filter(item => (!action || item.action === action) && (!needle || `${item.operator} ${item.detail}`.toLowerCase().includes(needle)));

  return <Page>
    <PageHeader title="操作记录" description="平台管理员在这里做过的每一次修改，最近 500 条。" />
    <LoadError error={audit.error} onRetry={() => void audit.refetch()} />
    <div className="panel">
      <div className="panel-toolbar">
        <Input.Search allowClear placeholder="搜索操作人或内容" style={{ width: 240 }} onChange={event => setSearch(event.target.value)} />
        <Select allowClear placeholder="全部操作" style={{ width: 160 }} value={action} onChange={setAction} options={actions.map(value => ({ value, label: value }))} />
      </div>
      <Table<AuditEntry> rowKey={(row, index) => `${row.created_at}-${index}`} loading={audit.isLoading} dataSource={rows}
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
