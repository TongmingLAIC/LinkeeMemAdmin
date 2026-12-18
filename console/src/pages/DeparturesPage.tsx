import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App, Button, Input, Popconfirm, Select, Space, Typography } from "antd";
import { api, send } from "../api/client";
import type { Member } from "../api/types";
import { errorText, useSession } from "../components/common";

export function DeparturesPage({ base, members }: { base: string; members: Member[] }) {
  const [removing, setRemoving] = useState<string>();
  const [person, setPerson] = useState("");
  const [target, setTarget] = useState<string>();
  const { message } = App.useApp();
  const client = useQueryClient();
  const user = useSession()?.user.username;
  const write = useMutation({
    mutationFn: ({ path, body }: { path: string; body: Record<string, string> }) => send("POST", base + "/departures" + path, body),
    onSuccess: (_result, { path, body }) => {
      if (!path) { setRemoving(undefined); setPerson(body.person); }
      void client.invalidateQueries({ queryKey: [user] });
      void message.success(path === "/purge" ? "已清除离职资料" : path === "/transfer" ? "已转交资料" : "已移出成员并归档资料");
    },
    onError: error => void message.error(errorText(error, "离职处理失败")),
  });
  const download = useMutation({
    mutationFn: (id: string) => api<{ jsonl: string }>(base + "/departures/export?person=" + encodeURIComponent(id)),
    onSuccess: ({ jsonl }, id) => {
      const url = URL.createObjectURL(new Blob([jsonl], { type: "application/x-ndjson" }));
      const link = document.createElement("a"); link.href = url; link.download = id + ".jsonl";
      document.body.append(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    onError: error => void message.error(errorText(error, "导出失败")),
  });
  const options = members.map(m => ({ value: m.person, label: m.display_name + "（" + m.person + "）" }));
  const id = person.trim();
  return <Space direction="vertical" size="large">
    <section><Typography.Title level={5}>办理离职</Typography.Title>
      <Space wrap><Select aria-label="离职成员" placeholder="选择团队成员" style={{ minWidth: 180 }}
        value={removing} onChange={setRemoving} options={options} />
        <Popconfirm title="移出成员、吊销访问权限并归档其个人资料？" okText="确认移出" cancelText="取消"
          onConfirm={() => removing && write.mutate({ path: "", body: { person: removing } })}>
          <Button disabled={!removing || write.isPending}>办理离职</Button>
        </Popconfirm></Space>
    </section>
    <section><Typography.Title level={5}>已归档的离职资料</Typography.Title>
      <Space wrap><Input aria-label="离职人员标识" placeholder="离职人员标识" value={person} onChange={e => setPerson(e.target.value)} />
        <Button disabled={!id} loading={download.isPending} onClick={() => download.mutate(id)}>导出 JSONL</Button>
        <Select aria-label="接收人" placeholder="选择接收人" style={{ minWidth: 180 }} value={target} onChange={setTarget}
          options={options.filter(item => item.value !== id)} />
        <Popconfirm title="转交资料并恢复到接收人的个人层？" okText="确认转交" cancelText="取消"
          onConfirm={() => target && write.mutate({ path: "/transfer", body: { person: id, to: target } })}>
          <Button disabled={!id || !target || id === target || write.isPending}>转交资料</Button></Popconfirm>
        <Popconfirm title="立即彻底清除该成员归档的个人资料？" okText="确认清除" cancelText="取消"
          onConfirm={() => write.mutate({ path: "/purge", body: { person: id } })}>
          <Button danger disabled={!id || write.isPending}>立即清除</Button></Popconfirm></Space>
    </section>
  </Space>;
}
