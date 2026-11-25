import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Empty, Input, Segmented, Select, Space, Tag, Typography } from "antd";
import { Lock, RefreshCw, Search, Send, Users } from "lucide-react";
import { send } from "../api/client";
import type { Layer, Member, MemoryItem, RecallColumn, RecallHit } from "../api/types";
import { errorText, Mono, relativeTime, RoleTag, useAdmin, useSession } from "../components/common";

const TEAM = "@team";

/** 团队层所有成员可见；个人层只有本人（和被授权的人、团队管理员）可见。 */
export function LayerTag({ layer, person }: { layer: Layer; person?: string }) {
  return layer === "team"
    ? <Tag color="blue" bordered={false} icon={<Users size={11} style={{ marginRight: 4, verticalAlign: -1 }} />}>团队共享</Tag>
    : <Tag color="gold" bordered={false} icon={<Lock size={11} style={{ marginRight: 4, verticalAlign: -1 }} />}>个人{person ? ` · ${person}` : ""}</Tag>;
}

const seconds = (value: number | string | undefined) =>
  typeof value === "number" ? value : value ? Date.parse(value) / 1000 : undefined;

export function MemoryTab({ base, members, active }: { base: string; members: Member[]; active: boolean }) {
  const { message } = App.useApp();
  const client = useQueryClient(), account = useSession()?.user.username;
  const memories = useAdmin<{ items: MemoryItem[] }>("memories", `${base}/memories`, { enabled: active, retry: false });
  const writers = members.filter(item => item.role !== "team_bot");
  const readers = members.filter(item => item.role !== "ingestor");

  const [actor, setActor] = useState<string>(TEAM), [content, setContent] = useState("");
  const [query, setQuery] = useState(""), [people, setPeople] = useState<string[]>();
  const [filter, setFilter] = useState<"all" | Layer>("all");
  const chosen = people ?? readers.slice(0, 3).map(item => item.person);

  const save = useMutation({
    mutationFn: () => send("POST", `${base}/playground/save`, { as: actor, content: content.trim() }),
    onSuccess: () => {
      message.success(actor === TEAM ? "已写入团队共享记忆" : `已写入 ${actor} 的个人记忆`);
      setContent(""); void client.invalidateQueries({ queryKey: [account] });
    },
    onError: cause => message.error(errorText(cause, "写入失败")),
  });
  const recall = useMutation({
    mutationFn: () => send<{ query: string; columns: RecallColumn[] }>("POST", `${base}/playground/recall`, { query: query.trim(), people: chosen }),
    onError: cause => message.error(errorText(cause, "召回失败")),
  });

  const all = memories.data?.items ?? [];
  const rows = all.filter(item => filter === "all" || item.layer === filter);
  const teamCount = all.filter(item => item.layer === "team").length;

  return <div className="memory-tab">
    <div className="memory-grid">
      <section className="memory-card">
        <h3>写入记忆</h3>
        <p>以团队身份写入的是共享记忆，所有成员都能召回；以成员身份写入的是个人记忆，只有本人能召回。</p>
        <Select value={actor} onChange={setActor} style={{ width: "100%" }} options={[
          { value: TEAM, label: <span><Users size={13} style={{ verticalAlign: -2, marginRight: 6 }} />团队共享（管理员写入）</span> },
          ...writers.map(item => ({ value: item.person, label: <span><Lock size={13} style={{ verticalAlign: -2, marginRight: 6 }} />{item.display_name} 的个人记忆</span> })),
        ]} />
        <Input.TextArea value={content} onChange={event => setContent(event.target.value)} rows={3} maxLength={2000} showCount
          placeholder={actor === TEAM ? "例如：周会改到每周一上午十点" : "例如：我习惯用深色主题，代码缩进 2 个空格"} style={{ marginTop: 10 }} />
        <Button type="primary" icon={<Send size={14} />} disabled={!content.trim()} loading={save.isPending} onClick={() => save.mutate()} style={{ marginTop: 10 }}>写入</Button>
      </section>

      <section className="memory-card">
        <h3>对比召回</h3>
        <p>用同一个问题，分别以几位成员的身份召回，看每个人能看到哪些记忆。</p>
        <Select mode="multiple" value={chosen} onChange={setPeople} maxCount={6} style={{ width: "100%" }} placeholder="选择成员"
          options={readers.map(item => ({ value: item.person, label: item.display_name }))} />
        <Space.Compact style={{ width: "100%", marginTop: 10 }}>
          <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="例如：周会、主题、缩进" onPressEnter={() => query.trim() && chosen.length && recall.mutate()} />
          <Button type="primary" icon={<Search size={14} />} disabled={!query.trim() || !chosen.length} loading={recall.isPending} onClick={() => recall.mutate()}>召回</Button>
        </Space.Compact>
      </section>
    </div>

    {recall.data && <div className="recall-columns">{recall.data.columns.map(column => <div key={column.person} className="recall-column">
      <div className="recall-column-head"><strong>{column.display_name}</strong><Mono>{column.person}</Mono><RoleTag role={column.role} /></div>
      {column.error ? <Alert type="warning" showIcon message={column.error} />
        : column.results?.length ? column.results.map(hit => <RecallCard key={hit.id} hit={hit} />)
          : <Typography.Text type="secondary">没有召回到记忆</Typography.Text>}
    </div>)}</div>}

    <div className="memory-list-head">
      <h3>库里的记忆</h3>
      <Typography.Text type="secondary">共 {all.length} 条，团队共享 {teamCount} 条，个人 {all.length - teamCount} 条</Typography.Text>
      <span className="spacer" />
      <Segmented<"all" | Layer> size="small" value={filter} onChange={setFilter} options={[{ value: "all", label: "全部" }, { value: "team", label: "团队共享" }, { value: "member", label: "个人" }]} />
      <Button size="small" icon={<RefreshCw size={13} />} loading={memories.isFetching} onClick={() => void memories.refetch()}>刷新</Button>
    </div>
    {memories.error ? <Alert type="error" showIcon message={errorText(memories.error, "读取失败")} />
      : rows.length ? <ul className="memory-list">{rows.map(item => <li key={item.id}>
        <LayerTag layer={item.layer} person={item.layer === "member" ? item.person : undefined} />
        <span className="memory-text">{item.excerpt}</span>
        <time>{relativeTime(seconds(item.createdAt))}</time>
      </li>)}</ul>
        : <Empty description={memories.isLoading ? "加载中…" : "还没有记忆，先在上面写入几条"} />}
  </div>;
}

function RecallCard({ hit }: { hit: RecallHit }) {
  return <div className={`recall-card is-${hit.layer}`}>
    <LayerTag layer={hit.layer} person={hit.layer === "member" ? hit.person : undefined} />
    <span>{hit.content}</span>
  </div>;
}
