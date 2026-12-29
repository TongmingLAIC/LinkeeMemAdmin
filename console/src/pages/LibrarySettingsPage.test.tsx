import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "antd";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { LibrarySettingsPage } from "./LibrarySettingsPage";
import { MemoryDrawer } from "./MemoryTab";
import { ExperienceDrawer } from "./WorkspaceDetailPage";

const mocks = vi.hoisted(() => ({ api: vi.fn(), send: vi.fn() }));
vi.mock("../api/client", async importOriginal => ({
  ...(await importOriginal<typeof import("../api/client")>()),
  api: mocks.api,
  send: mocks.send,
  currentSession: () => ({ token: "test", user: { username: "operator" } }),
}));

beforeAll(() => {
  const computed = window.getComputedStyle;
  window.getComputedStyle = element => computed(element);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const base = "/api/workspaces/alpha";
const overview = { engine: { ok: true, mode: "enterprise", libraryControls: true } };

function show(page: React.ReactNode) {
  render(<QueryClientProvider client={new QueryClient()}><App>{page}</App></QueryClientProvider>);
}

describe("库设置与记忆管理", () => {
  it("保存当前库的默认召回内容，不改变已有的名额设置", async () => {
    mocks.api.mockResolvedValue({ settings: { "recall.layer_quota": 0.5, "recall.include": ["memory"] } });
    mocks.send.mockResolvedValue({ settings: { "recall.layer_quota": 0.5, "recall.include": ["memory", "events"] }, ignored: [] });
    show(<LibrarySettingsPage base={base} eventControls />);
    expect(await screen.findByRole("checkbox", { name: "记忆" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "事件" }));
    fireEvent.click(screen.getByText("保存召回内容"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/settings", { settings: { "recall.include": ["memory", "events"] } }));
  });

  it("只修改当前库的比例，允许设置为零", async () => {
    mocks.api.mockResolvedValue({ settings: { "recall.layer_quota": 0.5 } });
    mocks.send.mockResolvedValue({ settings: { "recall.layer_quota": 0 }, configured: ["recall.layer_quota"], ignored: [] });
    show(<LibrarySettingsPage base={base} />);
    expect(await screen.findByText("50%")).toBeInTheDocument();
    expect(screen.getByText("未启用")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "0" } });
    fireEvent.click(screen.getByText("保存设置"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/settings", { settings: { "recall.layer_quota": 0 } }));
    expect(await screen.findByText("0%")).toBeInTheDocument();
    expect(await screen.findByText("已启用")).toBeInTheDocument();
  });

  it("单独关闭术语保护时不启用团队记忆比例", async () => {
    mocks.api.mockResolvedValue({ settings: { "recall.layer_quota": 0.5, "terms.protect": true } });
    mocks.send.mockResolvedValue({ settings: { "recall.layer_quota": 0.5, "terms.protect": false }, ignored: [] });
    show(<LibrarySettingsPage base={base} />);
    fireEvent.click(await screen.findByRole("switch"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/settings", { settings: { "terms.protect": false } }));
    expect(screen.getByText("未启用")).toBeInTheDocument();
  });

  it("单独开启资料图谱抽取时提交 graph.extract", async () => {
    mocks.api.mockResolvedValue({ settings: { "recall.layer_quota": 0.5, "graph.extract": false } });
    mocks.send.mockResolvedValue({ settings: { "recall.layer_quota": 0.5, "graph.extract": true }, ignored: [] });
    show(<LibrarySettingsPage base={base} />);
    fireEvent.click(await screen.findByLabelText("后台从资料抽取图谱关系"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/settings", { settings: { "graph.extract": true } }));
  });

  it("保存图谱抽取参数和关系白名单", async () => {
    mocks.api.mockResolvedValue({ settings: {
      "recall.layer_quota": 0.5, "graph.extract": true, "graph.extract.minConfidence": 0.6,
      "graph.extract.maxPerSegment": 5, "graph.relations": [],
    } });
    mocks.send.mockResolvedValue({ settings: {
      "recall.layer_quota": 0.5, "graph.extract": true, "graph.extract.minConfidence": 0.6,
      "graph.extract.maxPerSegment": 5, "graph.relations": ["依赖", "负责"],
    }, ignored: [] });
    show(<LibrarySettingsPage base={base} />);
    const relations = await screen.findByLabelText("关系白名单");
    fireEvent.change(relations, { target: { value: "依赖，负责、依赖" } });
    fireEvent.click(screen.getByText("保存关系词表"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/settings", { settings: { "graph.relations": ["依赖", "负责"] } }));
  });

  it("从记忆详情取消置顶", async () => {
    mocks.api.mockImplementation(async (url: string) => url === "/api/overview" ? overview : {
      id: "m", content: "检查", kind: "fact", pinned: true, layer: "team", recordStatus: "active",
    });
    mocks.send.mockResolvedValue({ pinned: false });
    show(<MemoryDrawer base={base} itemId="m" onClose={() => undefined} />);
    fireEvent.click(await screen.findByText("取消置顶"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/memories/m/pin", { pinned: false }));
  });

  it("显示评分、版本和未核实的命令，确认后再回滚", async () => {
    mocks.api.mockImplementation(async (url: string) => url === "/api/overview" ? overview : {
      id: "exp", status: "approved", version: "2.0.0", canRollback: true, qualityScore: 0, draft: true,
      qualityDetail: { safe: 0 }, qualityNotes: "缺少前提", unverified: ["test-command"], termIssues: [{ term: "库位", found: "库味" }],
    });
    mocks.send.mockResolvedValue({ version: "1.0.0" });
    show(<ExperienceDrawer base={base} itemId="exp" onClose={() => undefined} />);
    expect(await screen.findByText("版本 2.0.0")).toBeInTheDocument();
    expect(screen.getByText("安全性 0 / 2")).toBeInTheDocument();
    expect(screen.getByText("缺少前提")).toBeInTheDocument();
    expect(screen.getByText("test-command")).toBeInTheDocument();
    expect(screen.getByText("建议用“库位”替换“库味”")).toBeInTheDocument();
    fireEvent.click(screen.getByText("回滚上一版"));
    expect(mocks.send).not.toHaveBeenCalled();
    await waitFor(() => expect(document.querySelector(".ant-popconfirm .ant-btn-primary")).not.toBeNull());
    fireEvent.click(document.querySelector(".ant-popconfirm .ant-btn-primary")!);
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/experiences/exp/rollback"));
    expect(await screen.findByText("已恢复版本 1.0.0")).toBeInTheDocument();
  });
});
