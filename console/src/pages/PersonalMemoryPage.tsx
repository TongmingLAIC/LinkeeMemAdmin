import { useState } from "react";
import { Alert, Button, Empty, Input, Result, Segmented, Tag, Typography } from "antd";
import { RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { MemoryItem, Overview } from "../api/types";
import { errorText, LoadError, Mono, Page, PageHeader, relativeTime, useAdmin } from "../components/common";
import { LayerTag, MemoryDrawer } from "./MemoryTab";

const seconds = (value: number | string | undefined) =>
  typeof value === "number" ? value : value ? Date.parse(value) / 1000 : undefined;

export function PersonalMemoryPage() {
  const navigate = useNavigate();
  const overview = useAdmin<Overview>("overview", "/api/overview", { retry: false });
  const engine = overview.data?.engine;
  const personal = engine?.ok && engine.mode === "personal";

  const [state, setState] = useState<"active" | "archived">("active");
  const [draftQuery, setDraftQuery] = useState(""), [appliedQuery, setAppliedQuery] = useState("");
  const [openId, setOpenId] = useState<string>();
  const params = new URLSearchParams({ state });
  if (appliedQuery) params.set("q", appliedQuery);
  const memories = useAdmin<{ items: MemoryItem[] }>("personal-memories", `/api/personal/memories?${params}`, {
    enabled: !!personal, retry: false,
  });
  const rows = memories.data?.items ?? [];

  return <Page>
    <PageHeader title="个人记忆库" description="记忆服务没有配置团队公钥时，用共享令牌就能在这里查看、修改、归档或彻底删除记忆。" />
    <LoadError error={overview.error} onRetry={() => void overview.refetch()} />
    {engine && !engine.ok && <div className="panel"><Result status="warning" title="还没有连通记忆服务"
      subTitle={engine.message || "先填写记忆服务地址和共享令牌（LINKEE_MCP_TOKEN）。"}
      extra={<Button type="primary" onClick={() => navigate("/connection")}>去填写连接</Button>} /></div>}
    {engine?.ok && engine.mode !== "personal" && <div className="panel"><Result status="info" title="当前记忆服务运行在团队模式"
      subTitle="已经配置了公钥，记忆按团队隔离，请进入具体团队查看。"
      extra={<Button type="primary" onClick={() => navigate("/workspaces")}>打开团队列表</Button>} /></div>}
    {personal && <div className="panel"><div className="memory-tab">
      <div className="memory-list-head" style={{ borderTop: 0, paddingTop: 0 }}>
        <h3>库 <Mono>{engine.profile ?? "shared"}</Mono></h3>
        <Typography.Text type="secondary">当前 {rows.length} 条。点开可以改正文、归档、恢复或彻底删除。</Typography.Text>
        <span className="spacer" />
        <Input.Search size="small" value={draftQuery} placeholder="搜索正文" allowClear style={{ width: 200 }}
          onChange={event => { setDraftQuery(event.target.value); if (!event.target.value) setAppliedQuery(""); }}
          onSearch={value => setAppliedQuery(value.trim())} />
        <Segmented<"active" | "archived"> size="small" value={state} onChange={setState}
          options={[{ value: "active", label: "有效" }, { value: "archived", label: "已归档" }]} />
        <Button size="small" icon={<RefreshCw size={13} />} loading={memories.isFetching} onClick={() => void memories.refetch()}>刷新</Button>
      </div>
      {memories.error ? <Alert type="error" showIcon message={errorText(memories.error, "读取失败")} />
        : rows.length ? <ul className="memory-list">{rows.map(item => <li key={item.id} onClick={() => setOpenId(item.id)}>
          <LayerTag layer={item.layer} person={item.layer === "member" ? item.person : undefined} />
          <span className="memory-text">{item.excerpt}
            {item.supersedes ? ` · 替代 ${item.supersedes.slice(0, 8)}` : ""}
            {item.recallCount ? ` · 召回 ${item.recallCount} 次` : ""}</span>
          <span><Tag bordered={false}>{item.kind}</Tag><time>{relativeTime(seconds(item.createdAt))}</time></span>
        </li>)}</ul>
          : <Empty description={memories.isLoading ? "加载中…" : appliedQuery ? "没有匹配的记忆" : state === "archived" ? "没有已归档的记忆" : "库里还没有记忆"} />}
      <MemoryDrawer base="/api/personal" itemId={openId} onClose={() => setOpenId(undefined)} allowHardDelete />
    </div></div>}
  </Page>;
}
