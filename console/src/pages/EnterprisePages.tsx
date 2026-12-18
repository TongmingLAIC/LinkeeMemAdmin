import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { App, Button, Form, Input, Modal, Popconfirm, Select, Space, Table, Typography } from "antd";
import { send } from "../api/client";
import type { Member, Project, ProjectList, Term } from "../api/types";
import { errorText, LoadError, Mono, useAdmin } from "../components/common";

type ProjectRow = Project & { key: string };

export function ProjectsPage({ base, members }: { base: string; members: Member[] }) {
  const { message } = App.useApp();
  const list = useAdmin<ProjectList>("projects", base + "/projects", { retry: false });
  const projects = list.data?.projects ?? {};
  const [edit, setEdit] = useState<ProjectRow>();
  const options = members.map(item => ({ value: item.person, label: item.display_name + "（" + item.person + "）" }));
  const write = useMutation({
    mutationFn: (payload: ProjectList) => send("PUT", base + "/projects", payload),
    onSuccess: () => { setEdit(undefined); message.success("已保存项目"); void list.refetch(); },
    onError: error => message.error(errorText(error, "保存项目失败")),
  });
  const save = ({ key, members, owner, title }: ProjectRow) => {
    if (!edit?.key && Object.hasOwn(projects, key)) {
      message.warning("项目标识已存在，请在列表中编辑");
      return;
    }
    write.mutate({ projects: { ...projects, [key]: { members, owner: owner ?? "", title: title || key } } });
  };
  return <>
    <LoadError error={list.error} onRetry={() => void list.refetch()} />
    <div className="panel-toolbar">
      <Button type="primary" disabled={!list.data || list.isFetching || write.isPending}
        onClick={() => setEdit({ key: "", title: "", members: [], owner: "" })}>添加项目</Button>
      <Typography.Text type="secondary">选择能访问项目记忆的成员，并指定负责人。</Typography.Text>
    </div>
    <Table<ProjectRow> rowKey="key" loading={list.isFetching || write.isPending}
      dataSource={Object.entries(projects).map(([key, value]) => ({ key, ...value }))}
      pagination={{ pageSize: 20, hideOnSinglePage: true }} columns={[
        { title: "项目", render: (_, row) => <span>{row.title} <Mono>{row.key}</Mono></span> },
        { title: "成员", render: (_, row) => row.members.join("、") || "—" },
        { title: "负责人", render: (_, row) => row.owner || "—" },
        { title: "操作", render: (_, row) => <Space>
          <Button type="link" onClick={() => setEdit(row)}>编辑</Button>
          <Popconfirm title="删除项目配置？项目记忆会保留。" okText="删除" cancelText="取消" onConfirm={() => {
            const next = { ...projects };
            delete next[row.key];
            write.mutate({ projects: next });
          }}><Button type="link" danger>删除</Button></Popconfirm>
        </Space> },
      ]} />
    <Modal open={!!edit} title={edit?.key ? "编辑项目" : "添加项目"} destroyOnHidden
      footer={null} onCancel={() => setEdit(undefined)}>
      <Form<ProjectRow> layout="vertical" preserve={false} initialValues={edit} onFinish={save}>
        <Form.Item name="key" label="项目标识" rules={[{ required: true, pattern: /^[A-Za-z0-9_.一-鿿-]{1,40}$/, message: "请填写 1 到 40 个中文、字母、数字、点、下划线或连字符" }]}>
          <Input disabled={!!edit?.key} /></Form.Item>
        <Form.Item name="title" label="项目名称"><Input /></Form.Item>
        <Form.Item name="members" label="成员"><Select mode="multiple" options={options} /></Form.Item>
        <Form.Item name="owner" label="负责人"><Select allowClear options={options} /></Form.Item>
        <Button type="primary" htmlType="submit" loading={write.isPending}>保存项目</Button>
      </Form>
    </Modal>
  </>;
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("文件读取失败"));
    reader.readAsDataURL(file);
  });
}

interface TermList { items: Term[]; packs: string[]; written: number }
type TermForm = Omit<Term, "id" | "pack" | "aliases"> & { aliases: string };

export function TermsPage({ base }: { base: string }) {
  const { message } = App.useApp();
  const list = useAdmin<TermList>("terms", base + "/terms", { retry: false });
  const [edit, setEdit] = useState<Partial<Term>>();
  const [pack, setPack] = useState<string>();
  const [file, setFile] = useState<File>();
  const input = useRef<HTMLInputElement>(null);
  const write = useMutation({
    mutationFn: async ({ path, data }: { path: string; data: object }) => {
      const payload = path === "/import" && file ? { ...data, filename: file.name, file: await readFile(file) } : data;
      return send<TermList>("POST", base + "/terms" + path, payload);
    },
    onSuccess: (result, { path }) => {
      if (path === "/import") {
        if (input.current) input.current.value = "";
        setFile(undefined);
        setPack(undefined);
        message.success("已导入 " + result.written + " 条术语");
      } else message.success(path ? "已删除术语" : "已保存术语");
      setEdit(undefined);
      void list.refetch();
    },
    onError: error => message.error(errorText(error, "更新术语失败")),
  });
  return <>
    <LoadError error={list.error} onRetry={() => void list.refetch()} />
    <Typography.Paragraph type="secondary">
      支持 Excel（.xlsx）或 UTF-8 CSV，文件不超过 380 KB。首行依次填写术语、别名、类型、英文名、释义、项目。多个别名用顿号或分号分隔。
      同项目同名的术语会按表格更新，行业包只补充缺少的术语。
    </Typography.Paragraph>
    <Space wrap style={{ marginBottom: 16 }}>
      <Button type="primary" onClick={() => setEdit({})}>添加术语</Button>
      <input type="file" ref={input} aria-label="选择术语文件" accept=".csv,.xlsx" onChange={event => {
        const value = event.currentTarget.files?.[0];
        if (value && value.size > 380 * 1024) {
          message.error("文件过大，请分批导入");
          event.currentTarget.value = "";
          setFile(undefined);
        } else setFile(value);
      }} />
      <Select allowClear value={pack} onChange={setPack} placeholder="可选行业包" style={{ width: 140 }}
        options={list.data?.packs.map(value => ({ value, label: value }))} />
      <Button loading={write.isPending} disabled={!pack && !file}
        onClick={() => write.mutate({ path: "/import", data: { pack } })}>导入术语</Button>
    </Space>
    <Table<Term> rowKey="id" dataSource={list.data?.items} loading={list.isFetching || write.isPending}
      pagination={{ pageSize: 20, hideOnSinglePage: true }} scroll={{ x: 800 }} columns={[
        { title: "术语", dataIndex: "term" },
        { title: "别名", render: (_, row) => row.aliases.join("、") },
        { title: "类型", dataIndex: "kind" }, { title: "英文名", dataIndex: "english" },
        { title: "释义", dataIndex: "definition" }, { title: "项目", render: (_, row) => row.project || "全库" },
        { title: "行业包", dataIndex: "pack" },
        { title: "操作", render: (_, row) => <Space>
          <Button type="link" onClick={() => setEdit(row)}>编辑</Button>
          <Popconfirm title="删除这条术语？" okText="删除" cancelText="取消"
            onConfirm={() => write.mutate({ path: "/delete", data: { id: row.id } })}>
            <Button type="link" danger>删除</Button>
          </Popconfirm>
        </Space> },
      ]} />
    <Modal open={!!edit} title={edit?.id ? "编辑术语" : "添加术语"} destroyOnHidden
      footer={null} onCancel={() => setEdit(undefined)}>
      <Form<TermForm> layout="vertical" preserve={false} initialValues={{ ...edit, aliases: edit?.aliases?.join("、") }}
        onFinish={data => write.mutate({ path: "", data: { ...data, id: edit?.id } })}>
        <Form.Item name="term" label="术语" rules={[{ required: true, whitespace: true, message: "请填写术语" }]}><Input maxLength={120} /></Form.Item>
        <Form.Item name="aliases" label="别名"><Input placeholder="用顿号或分号分隔" /></Form.Item>
        <Form.Item name="kind" label="类型"><Input /></Form.Item>
        <Form.Item name="english" label="英文名" rules={[{ pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, message: "请使用小写字母或数字，单词间用连字符" }]}><Input maxLength={64} /></Form.Item>
        <Form.Item name="definition" label="释义"><Input.TextArea /></Form.Item>
        <Form.Item name="project" label="项目"><Input placeholder="填写项目标识，留空为全库" /></Form.Item>
        <Button type="primary" htmlType="submit" loading={write.isPending}>保存术语</Button>
      </Form>
    </Modal>
  </>;
}
