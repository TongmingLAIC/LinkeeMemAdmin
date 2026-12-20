import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "antd";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GovernancePage } from "./GovernancePage";
import { DeparturesPage } from "./DeparturesPage";
import { GovernanceSettings } from "./GovernanceSettings";

const mocks = vi.hoisted(() => ({ api: vi.fn(), send: vi.fn() }));
vi.mock("../api/client", async importOriginal => ({
  ...(await importOriginal<typeof import("../api/client")>()), api: mocks.api, send: mocks.send,
  currentSession: () => ({ token: "test", user: { username: "operator" } }),
}));
beforeAll(() => {
  const computed = window.getComputedStyle;
  window.getComputedStyle = element => computed(element);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const base = "/api/workspaces/alpha";
const proposal = { id: "c1", kind: "conflict", layer: "team", status: "open", person: "a",
  project: "acme", reason: "交货日期不同", detector: "write", created_at: 1770000000, targets: ["m1", "m2"] };
function show(page: React.ReactNode) {
  render(<QueryClientProvider client={new QueryClient()}><App>{page}</App></QueryClientProvider>);
}
function select(label: string, value: string) {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: label }));
  fireEvent.click(screen.getAllByText(value).at(-1)!);
}
describe("资料治理", () => {
  it("比较双方证据、合并、从已执行历史撤回", async () => {
    let resolved = false;
    mocks.api.mockImplementation(async (path: string) => {
      if (path.endsWith("/stats")) return { groups: [{ project: "acme", open: resolved ? 0 : 1, overdue: 1 }] };
      if (path.includes("/conflict?id=")) return { ...proposal, items: [
        { id: "m1", content: "周二交货", person: "a", layer: "team", origin: "agent", support: 1, recallCount: 3,
          evidence: [{ source_kind: "record", source_ref: "r1", text: "邮件原文" }] },
        { id: "m2", content: "周三交货", person: "b", layer: "team", origin: "agent", support: 1, recallCount: 1 },
      ] };
      const history = new URLSearchParams(path.split("?")[1]).get("status") === "applied";
      return { items: resolved === history ? [{ ...proposal, status: resolved ? "applied" : "open" }] : [] };
    });
    mocks.send.mockImplementation(async (_method: string, path: string) => { resolved = path.endsWith("/resolve"); return {}; });
    show(<GovernancePage base={base} conflicts />);
    fireEvent.click(await screen.findByText("交货日期不同"));
    expect(await screen.findByText("周二交货")).toBeInTheDocument();
    expect(screen.getByText("周三交货")).toBeInTheDocument();
    fireEvent.click(screen.getByText("record · r1"));
    expect(screen.getByText("邮件原文")).toBeVisible();
    select("裁决方式", "合并内容");
    fireEvent.change(screen.getByLabelText("合并后的正文"), { target: { value: "周三统一交货" } });
    fireEvent.click(screen.getByText("提交裁决"));
    fireEvent.click(await screen.findByText("确认裁决"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/conflicts/resolve", { id: "c1", action: "merge", content: "周三统一交货" }));
    select("处理状态", "已执行");
    fireEvent.click(await screen.findByText("撤回处理"));
    fireEvent.click(await screen.findByText(/^确\s*认$/));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/conflicts/undo", { id: "c1" }));
  }, 30000);
  it("按项目汇总待处理数，按冲突单的 A/B 身份划分范围", async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path.endsWith("/stats")) return { groups: [
        { project: "acme", layer: "team", status: "open", open: 2, overdue: 1 },
        { project: "acme", layer: "member", status: "open", open: 3, overdue: 2 },
        { project: "acme", layer: "team", status: "applied", open: 0, overdue: 0 },
      ] };
      if (path.includes("/conflict?id=")) return { ...proposal,
        payload: { a: "m2", b: "m1", suggestion: {} },
        items: [{ id: "m1", content: "周二交货" }, { id: "m2", content: "周三交货" }],
      };
      return { items: [proposal] };
    });
    mocks.send.mockResolvedValue({ status: "applied" });
    show(<GovernancePage base={base} conflicts />);
    fireEvent.click(await screen.findByText("交货日期不同"));
    expect(screen.getAllByText("单待处理")).toHaveLength(1);
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText(/超过七天\s+3/)).toBeInTheDocument();
    expect(await screen.findByText("条目 A")).toBeInTheDocument();
    expect(screen.getByText("条目 A").compareDocumentPosition(screen.getByText("周三交货")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("条目 B").compareDocumentPosition(screen.getByText("周三交货")) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(screen.queryByText(/建议保留/)).not.toBeInTheDocument();
    select("裁决方式", "划分适用范围");
    fireEvent.change(screen.getByLabelText("条目 A项目"), { target: { value: "wed" } });
    fireEvent.change(screen.getByLabelText("条目 B项目"), { target: { value: "tue" } });
    fireEvent.click(screen.getByText("提交裁决"));
    fireEvent.click(await screen.findByText("确认裁决"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/conflicts/resolve",
      { id: "c1", action: "scope", scopes: { a: { project: "wed" }, b: { project: "tue" } } }));
  }, 20000);
  it("已撤回和共享审批不能在整理历史中再次撤回", async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path.endsWith("/status")) return { running: false, lastRunAt: 1770000000, durationMs: 125, autoApplied: 2 };
      const status = new URLSearchParams(path.split("?")[1]).get("status");
      return { items: status === "undone" ? [{ ...proposal, status, reason: "已恢复旧偏好" }] :
        status === "applied" ? [{ ...proposal, status, reason: "共享经验", kind: "share" },
          { ...proposal, id: "purged", status, reason: "已到期清除", kind: "fold", canUndo: false }] : [] };
    });
    show(<GovernancePage base={base} />);
    expect(await screen.findByText(/耗时 125 毫秒 · 自动执行 2 项/)).toBeInTheDocument();
    select("处理状态", "已撤回");
    expect(await screen.findByText("已恢复旧偏好")).toBeInTheDocument();
    expect(screen.queryByText("撤回处理")).not.toBeInTheDocument();
    select("处理状态", "已执行");
    expect(await screen.findByText("共享经验")).toBeInTheDocument();
    expect(screen.getByText("无法撤回")).toBeInTheDocument();
    expect(screen.queryByText("撤回处理")).not.toBeInTheDocument();
  }, 15000);
  it("接受替换建议时保留引擎指定的偏好", async () => {
    mocks.api.mockImplementation(async (path: string) => path.endsWith("/status") ? { running: false } :
      { items: [{ ...proposal, kind: "supersede", payload: { winner: "m2" } }] });
    mocks.send.mockResolvedValue({ status: "applied" });
    show(<GovernancePage base={base} />);
    fireEvent.click(await screen.findByText("保留建议的偏好"));
    fireEvent.click(await screen.findByText(/^确\s*认$/));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/tidy/proposals/apply", { id: "c1", winner: "m2" }));
  }, 15000);
  it("在当前库忽略一张整理建议", async () => {
    mocks.api.mockImplementation(async (path: string) => path.endsWith("/status") ? { running: false } : {items: [{...proposal,kind:"duplicate"}]});
    mocks.send.mockResolvedValue({});
    show(<GovernancePage base={base} />);
    fireEvent.click(await screen.findByText("忽略建议"));
    fireEvent.click(await screen.findByText(/^确\s*认$/));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/tidy/proposals/dismiss", {id:"c1"}));
  }, 15000);
  it("只发送修改过的治理设置", async () => {
    mocks.api.mockResolvedValue({settings:{"conflict.low":0.6,"conflict.high":0.92,"tidy.auto_member":true}});
    mocks.send.mockResolvedValue({ignored:[]});
    show(<GovernanceSettings base={base} />);
    fireEvent.click(await screen.findByRole("switch", {name:"自动整理个人层"}));
    fireEvent.click(screen.getByText("保存治理设置"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/settings", {settings:{"tidy.auto_member":false}}));
  });
  it("转交前显示离职人员和当前团队接收人", async () => {
    mocks.send.mockResolvedValue({});
    show(<DeparturesPage base={base} members={[{ id:1,person:"alex",display_name:"接收者",role:"member",created_at:1 }]} />);
    fireEvent.change(screen.getByRole("textbox", {name:"离职人员标识"}), { target:{value:"former"} });
    select("接收人", "接收者（alex）");
    fireEvent.click(screen.getByText("转交资料"));
    fireEvent.click(await screen.findByText("确认转交"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/departures/transfer", { person:"former", to:"alex" }));
  }, 15000);
});
