import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "antd";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PersonalMemoryPage } from "./PersonalMemoryPage";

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

const path = "/api/personal/experiences";
const pending = { id: "exp-1", name: "部署", person: "operator", status: "pending" };

function open(personalExperiences?: boolean) {
  mocks.api.mockImplementation(async (url: string) => {
    if (url === "/api/overview") return { engine: { ok: true, mode: "personal", profile: "mine", personalExperiences } };
    if (url === path) return { items: [pending, { ...pending, id: "exp-2", name: "分析", qualityScore: 0 }] };
    if (url === path + "/exp-1") return { ...pending, content: "先检查环境" };
    return null;
  });
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><App>
    <PersonalMemoryPage />
  </App></MemoryRouter></QueryClientProvider>);
}

describe("个人记忆库", () => {
  it("旧引擎能打开记忆，但不请求审批列表", async () => {
    open();
    expect(await screen.findByText("库里的记忆")).toBeInTheDocument();
    expect(screen.queryByText("待评测经验")).not.toBeInTheDocument();
    expect(screen.queryByText("事件")).not.toBeInTheDocument();
    expect(screen.queryByText("共享审批")).not.toBeInTheDocument();
    expect(screen.queryByText("记录")).not.toBeInTheDocument();
    expect(screen.queryByText("整理建议")).not.toBeInTheDocument();
    expect(screen.queryByText("冲突与历史")).not.toBeInTheDocument();
    expect(screen.queryByText("治理设置")).not.toBeInTheDocument();
    expect(mocks.api).not.toHaveBeenCalledWith(expect.stringMatching(/^\/api\/personal\/(tidy|conflict)/));
    expect(mocks.api).not.toHaveBeenCalledWith("/api/personal/events");
    expect(screen.queryByText("库设置")).not.toBeInTheDocument();
    expect(mocks.api).not.toHaveBeenCalledWith(path);
  });

  it("区分无评分和零分，允许从个人库通过并发布技能", async () => {
    mocks.send.mockResolvedValue({ ok: true, skill: { published: true, name: "deploy" } });
    open(true);
    fireEvent.click(await screen.findByText("待评测经验"));
    expect(await screen.findByText("评分")).toBeInTheDocument();
    const row = within((await screen.findByText("部署")).closest("tr")!);
    expect(row.getByText("—")).toBeInTheDocument();
    expect(within(screen.getByText("分析").closest("tr")!).getByText("0")).toBeInTheDocument();
    fireEvent.click(row.getByText("查看全文"));
    const drawer = within(await screen.findByRole("dialog"));
    expect(await drawer.findByRole("checkbox", { name: /同时写入当前技能库/ })).toBeChecked();
    fireEvent.click(drawer.getByRole("button", { name: /通\s*过/ }));
    const confirm = await waitFor(() => {
      const button = document.querySelector<HTMLElement>(".ant-popconfirm .ant-btn-primary");
      if (!button) throw new Error("等待确认框");
      return button;
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", path + "/exp-1/approve", { publishSkill: true }));
    expect(await screen.findByText("已通过，这条经验已存入当前记忆库，并发布为技能 deploy")).toBeInTheDocument();
  }, 15000);
});
