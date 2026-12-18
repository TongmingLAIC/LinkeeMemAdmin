import { useState, type Key } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App, Button, DatePicker, Input, Popconfirm, Select, Space, Table } from "antd";
import { send } from "../api/client";
import type { LibraryRecord, RecordsList, ShareProposal, SharesList } from "../api/types";
import { errorText, formatTime, LoadError, useAdmin, useSession } from "../components/common";

const sources: Record<string, string> = {
  screen: "屏幕", gallery: "相册", sms: "短信", push: "推送", calendar: "日历",
  clipboard: "剪贴板", position: "地点", chat: "聊天", recording: "录音", note: "笔记",
  conversation: "对话原话", trajectory: "轨迹", custom: "自定义",
};

export function RecordsPage({ base }: { base: string }) {
  const [person, setPerson] = useState("");
  const [source, setSource] = useState("");
  const [between, setBetween] = useState<string[]>([]);
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<Key[]>([]);
  const { message } = App.useApp();
  const client = useQueryClient();
  const operator = useSession()?.user.username;
  const filters = new URLSearchParams();
  if (person) filters.set("person", person);
  if (source) filters.set("type", source);
  for (const date of between) filters.append("between", date);
  const cursor = cursors.at(-1);
  if (cursor) filters.set("cursor", cursor);
  const path = base + "/records" + (filters.size ? "?" + filters.toString() : "");
  const records = useAdmin<RecordsList>("records", path, { retry: false });

  function resetPage() {
    setCursors([]);
    setSelected([]);
  }
  const archive = useMutation({
    mutationFn: (ids: Key[]) => send<{ archived: number }>("POST", base + "/records/archive", { ids }),
    onSuccess: async result => {
      resetPage();
      await client.invalidateQueries({ queryKey: [operator, "records"] });
      void message.success(`已归档 ${result.archived} 条记录`);
    },
    onError: cause => void message.error(errorText(cause, "归档失败")),
  });
  return <Space direction="vertical" style={{ width: "100%" }}>
    <Space wrap>
      <Input.Search aria-label="筛选所属人" placeholder="所属人" allowClear onSearch={value => { setPerson(value.trim()); resetPage(); }} />
      <Select aria-label="记录来源" placeholder="所有来源" allowClear style={{ minWidth: 140 }}
        options={Object.entries(sources).map(([value, label]) => ({ value, label }))}
        onChange={value => { setSource(value || ""); resetPage(); }} />
      <DatePicker.RangePicker showTime onChange={range => {
        setBetween(range?.[0] && range[1] ? [range[0].toISOString(), range[1].toISOString()] : []);
        resetPage();
      }} />
      <Popconfirm title={`归档选中的 ${selected.length} 条记录？`} okText="确认归档" cancelText="取消"
        onConfirm={() => archive.mutate(selected)}>
        <Button disabled={!selected.length || archive.isPending}>归档选中记录</Button>
      </Popconfirm>
    </Space>
    <LoadError error={records.error} onRetry={() => void records.refetch()} />
    <Table<LibraryRecord> size="small" rowKey="id" pagination={false} loading={records.isFetching}
      rowSelection={{ selectedRowKeys: selected, onChange: setSelected, getCheckboxProps: row => ({ disabled: row.status !== "active" }) }}
      dataSource={records.data?.records ?? []}
      columns={[
        { title: "发生时间", dataIndex: "occurredAt", render: formatTime },
        { title: "所属人", dataIndex: "person" },
        { title: "来源", dataIndex: "sourceType", render: (value: string) => sources[value] ?? value },
        { title: "内容", dataIndex: "text" },
        { title: "状态", dataIndex: "status", render: value => value === "active" ? "有效" : value === "archived" ? "已归档" : value },
      ]} />
    <Space>
      <Button disabled={!cursors.length || records.isFetching} onClick={() => {
        setCursors(cursors.slice(0, -1)); setSelected([]);
      }}>上一页</Button>
      <Button disabled={!records.data?.cursor || records.isFetching} onClick={() => {
        if (records.data?.cursor) setCursors([...cursors, records.data.cursor]);
        setSelected([]);
      }}>下一页</Button>
    </Space>
  </Space>;
}

export function SharesPage({ base }: { base: string }) {
  const shares = useAdmin<SharesList>("shares", base + "/shares", { retry: false });
  const { message } = App.useApp();
  const review = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "reject" }) =>
      send<{ status: string }>("POST", base + "/shares/" + action, { id }),
    onSuccess: async result => {
      await shares.refetch();
      void message.success(result.status === "shared" ? "已通过共享" : "已拒绝共享");
    },
    onError: cause => void message.error(errorText(cause, "审批失败")),
  });
  const statusLabels: Record<string, string> = { open: "待审批", applied: "已通过", dismissed: "已拒绝" };
  return <>
    <LoadError error={shares.error} onRetry={() => void shares.refetch()} />
    <Table<ShareProposal> rowKey="id" size="small" loading={shares.isFetching} dataSource={shares.data?.shares ?? []}
      columns={[
        { title: "提交人", dataIndex: "person" }, { title: "记忆内容", dataIndex: "content" },
        { title: "说明", dataIndex: "reason" }, { title: "状态", dataIndex: "status", render: (value: string) => statusLabels[value] ?? value },
        { title: "操作", render: (_, row) => row.status === "open" && <Space>
          <Popconfirm title="通过后，团队成员可读取这条记忆。" okText="确认通过" cancelText="取消"
            onConfirm={() => review.mutate({ id: row.id, action: "approve" })}>
            <Button size="small" disabled={review.isPending}>通过共享</Button>
          </Popconfirm>
          <Popconfirm title="拒绝这条共享申请？" okText="确认拒绝" cancelText="取消"
            onConfirm={() => review.mutate({ id: row.id, action: "reject" })}>
            <Button size="small" disabled={review.isPending}>拒绝共享</Button>
          </Popconfirm>
        </Space> },
      ]} />
  </>;
}
