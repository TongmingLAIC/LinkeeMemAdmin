import { useState } from "react";
import { Input, Segmented, Select } from "antd";
import type { IssuedToken, WorkspaceSummary } from "../api/types";
import { LoadError, Page, PageHeader, StatRow, tokenState, useAdmin } from "../components/common";
import { TokenTable, useRevoke } from "./WorkspaceDetailPage";

type Filter = "all" | "live" | "expiring" | "ended";

export function TokensPage() {
  const tokens = useAdmin<{ items: IssuedToken[] }>("tokens", "/api/tokens");
  const workspaces = useAdmin<{ items: WorkspaceSummary[] }>("workspaces", "/api/workspaces");
  const revoke = useRevoke(token => `/api/workspaces/${encodeURIComponent(token.workspace)}`);
  const [filter, setFilter] = useState<Filter>("live"), [search, setSearch] = useState(""), [workspace, setWorkspace] = useState<string>();

  const all = tokens.data?.items ?? [];
  const needle = search.trim().toLowerCase();
  const rows = all.filter(token => {
    const state = tokenState(token);
    const matches = filter === "all" || (filter === "live" ? state === "active" || state === "expiring" : filter === "expiring" ? state === "expiring" : state === "expired" || state === "revoked");
    return matches && (!workspace || token.workspace === workspace)
      && (!needle || [token.person, token.client_name, token.jti].some(value => value.toLowerCase().includes(needle)));
  });
  const count = (state: string) => all.filter(token => tokenState(token) === state).length;

  return <Page>
    <PageHeader title="访问令牌" description="管理平台签发的全部令牌。令牌用私钥签名，记忆服务用公钥校验；签发时只显示一次，平台不保留令牌正文。到团队的接入端页签发新令牌。" />
    <StatRow loading={!tokens.data} stats={[
      { label: "有效", value: count("active") + count("expiring"), hint: `共签发 ${all.length} 个`, gradient: true },
      { label: "24 小时内到期", value: count("expiring"), alert: count("expiring") > 0 },
      { label: "已过期", value: count("expired") },
      { label: "已吊销", value: count("revoked") },
    ]} />
    <LoadError error={tokens.error} onRetry={() => void tokens.refetch()} />
    <div className="panel">
      <div className="panel-toolbar">
        <Input.Search allowClear placeholder="搜索人员、接入端或编号" style={{ width: 240 }} onChange={event => setSearch(event.target.value)} />
        <Select allowClear placeholder="全部团队" style={{ width: 180 }} value={workspace} onChange={setWorkspace}
          options={(workspaces.data?.items ?? []).map(item => ({ value: item.name, label: item.title }))} />
        <Segmented<Filter> value={filter} onChange={setFilter} options={[{ value: "live", label: "有效" }, { value: "expiring", label: "即将到期" },
          { value: "ended", label: "已失效" }, { value: "all", label: "全部" }]} />
      </div>
      <TokenTable rows={rows} loading={tokens.isLoading} onRevoke={token => revoke.mutate(token)} showWorkspace />
    </div>
  </Page>;
}
