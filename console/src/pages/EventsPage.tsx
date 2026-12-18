import { useState } from "react";
import { Button, DatePicker, Descriptions, Drawer, Empty, Input, Space, Table, Typography } from "antd";
import type { EventsList, LibraryEvent } from "../api/types";
import { formatTime, LoadError, useAdmin } from "../components/common";

function EventDetails({ base, lookup }: { base: string; lookup: { id: string } | { key: string } }) {
  const [pages, setPages] = useState<string[]>([]);
  const params = new URLSearchParams(lookup);
  if (pages.length) params.set("cursor", pages[pages.length - 1]);
  const detail = useAdmin<EventsList>("event", base + "/event?" + params, { retry: false });
  return <Space direction="vertical" style={{ width: "100%" }}>
    <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
    {!detail.isFetching && !detail.error && !detail.data?.events.length && <Empty description="没有找到事件" />}
    {detail.data?.events.map(event => <section key={event.id}>
      <Descriptions size="small" column={1} items={[
        { key: "id", label: "事件编号", children: event.id },
        { key: "keys", label: "单号", children: event.keys.map(item => item.value).join("、") || "—" },
        { key: "time", label: "发生时间", children: formatTime(event.start) + " 至 " + formatTime(event.end) },
      ]} />
      {event.card && <><Typography.Title level={5}>{event.card.title}</Typography.Title>
        <Typography.Paragraph>{event.card.summary}</Typography.Paragraph></>}
      <Table rowKey="id" size="small" pagination={false} loading={detail.isFetching} dataSource={event.members ?? []}
        columns={[{ title: "发生时间", dataIndex: "at", render: formatTime }, { title: "来源", dataIndex: "type" },
          { title: "记录原文", dataIndex: "text" }]} />
    </section>)}
    <Space>
      <Button disabled={!pages.length || detail.isFetching} onClick={() => setPages(pages.slice(0, -1))}>上一页记录</Button>
      <Button disabled={!detail.data?.cursor || detail.isFetching} onClick={() => {
        if (detail.data?.cursor) setPages([...pages, detail.data.cursor]);
      }}>下一页记录</Button>
    </Space>
  </Space>;
}

export function EventsPage({ base }: { base: string }) {
  const [between, setBetween] = useState<string[]>([]);
  const [cursors, setCursors] = useState<string[]>([]);
  const [lookup, setLookup] = useState<{ id: string } | { key: string }>();
  const query = new URLSearchParams();
  for (const date of between) query.append("between", date);
  if (cursors.length) query.set("cursor", cursors[cursors.length - 1]);
  const list = useAdmin<EventsList>("events", base + "/events" + (query.size ? "?" + query : ""), { retry: false });
  return <Space direction="vertical" style={{ width: "100%" }}>
    <Space wrap>
      <Input.Search aria-label="按单号查找事件" placeholder="订单号或运单号" enterButton="查找事件" onSearch={key => {
        if (key.trim()) setLookup({ key: key.trim() });
      }} />
      <DatePicker.RangePicker showTime onChange={range => {
        setBetween(range?.[0] && range[1] ? [range[0].toISOString(), range[1].toISOString()] : []);
        setCursors([]);
      }} />
    </Space>
    <LoadError error={list.error} onRetry={() => void list.refetch()} />
    <Table<LibraryEvent> rowKey="id" size="small" pagination={false} dataSource={list.data?.events ?? []}
      loading={list.isFetching} columns={[
        { title: "事件", render: (_, event) => <Button type="link" onClick={() => setLookup({ id: event.id })}>
          {event.card?.title || event.id}</Button> },
        { title: "单号", render: (_, event) => event.keys.map(item => item.value).join("、") },
        { title: "开始时间", dataIndex: "start", render: formatTime },
        { title: "结束时间", dataIndex: "end", render: formatTime },
      ]} />
    <Space>
      <Button disabled={!cursors.length || list.isFetching} onClick={() => setCursors(cursors.slice(0, -1))}>上一页事件</Button>
      <Button disabled={!list.data?.cursor || list.isFetching} onClick={() => {
        if (list.data?.cursor) setCursors([...cursors, list.data.cursor]);
      }}>下一页事件</Button>
    </Space>
    <Drawer title="事件详情" open={!!lookup} width={720} onClose={() => setLookup(undefined)} destroyOnHidden>
      {lookup && <EventDetails key={JSON.stringify(lookup)} base={base} lookup={lookup} />}
    </Drawer>
  </Space>;
}
