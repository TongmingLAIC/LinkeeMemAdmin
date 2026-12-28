import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "antd";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AuditPage } from "./AuditPage";
import { TermsPage, ProjectsPage } from "./EnterprisePages";
import { GrantsTab } from "./WorkspaceDetailPage";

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
const overview = { engine: { ok: true, mode: "enterprise", projectControls: true }, workspaces: [{ name: "alpha", title: "测试库" }] };

function show(page: React.ReactNode) {
  render(<QueryClientProvider client={new QueryClient()}><App>{page}</App></QueryClientProvider>);
}

describe("项目、术语和授权", () => {
  it("编辑项目时保留其他项目和已有成员", async () => {
    const projects = { A: { title: "研发", owner: "alex", members: ["alex"] }, B: { title: "设计", owner: "", members: [] } };
    mocks.api.mockResolvedValue({ projects });
    mocks.send.mockResolvedValue({ projects });
    show(<ProjectsPage base={base} members={[]} />);
    fireEvent.click((await screen.findAllByText("编辑"))[0]);
    fireEvent.change(await screen.findByDisplayValue("研发"), { target: { value: "研发组" } });
    fireEvent.click(screen.getByText("保存项目"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("PUT", base + "/projects", {
      projects: { ...projects, A: { ...projects.A, title: "研发组" } },
    }));
  });

  it("只把选中的术语文件发给当前记忆库", async () => {
    mocks.api.mockResolvedValue({ items: [], packs: ["制造"] });
    mocks.send.mockResolvedValue({ written: 1 });
    show(<TermsPage base={base} />);
    const file = new File(["术语,别名\n产品甲,甲"], "terms.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText("选择术语文件"), { target: { files: [file] } });
    fireEvent.click(screen.getByText("导入术语"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", base + "/terms/import",
      expect.objectContaining({ filename: "terms.csv", file: expect.any(String) })));
    expect(await screen.findByText("已导入 1 条术语")).toBeInTheDocument();
  });

  it("显示授权的项目、类型、原因和过期状态", async () => {
    mocks.api.mockResolvedValue({ projects: {} });
    show(<GrantsTab base={base} loading={false} scoped data={{
      title: "研发", name: "alpha", created_at: 1, members: [], groups: [], clients: [], tokens: [],
      grants: [{ reader: "a", subject: "b", created_at: 2, projects: ["A"], kinds: ["fact"], expires_at: 3, reason: "交接" }],
    }} />);
    expect(screen.getByText("A · 事实")).toBeInTheDocument();
    expect(screen.getByText("交接")).toBeInTheDocument();
    expect(screen.getByText("已过期")).toBeInTheDocument();
  });

  it("只在选择私有读取筛选后读取指定团队的审计", async () => {
    mocks.api.mockImplementation(async (url: string) => url === "/api/overview" ? overview : {
      items: url.endsWith("/private-audit")
        ? [{ operator: "admin", detail: "读取成员甲 2 条", action: "管理员读取私有记忆", created_at: 1 }] : [],
    });
    show(<AuditPage />);
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith("/api/overview"));
    expect(mocks.api).not.toHaveBeenCalledWith(base + "/private-audit");
    fireEvent.mouseDown(screen.getByRole("combobox"));
    fireEvent.click((await screen.findAllByText("管理员读取私有记忆")).at(-1)!);
    expect(await screen.findByText("读取成员甲 2 条")).toBeInTheDocument();
    expect(mocks.api).toHaveBeenCalledWith(base + "/private-audit");
  });
});
