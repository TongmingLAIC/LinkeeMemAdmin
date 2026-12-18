import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "antd";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CrossClientsDrawer } from "./CrossClientsDrawer";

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
function show(page: React.ReactNode) {
  render(<QueryClientProvider client={new QueryClient()}><App>{page}</App></QueryClientProvider>);
}

const details = {
  display_name: "张三",
  memberships: [{ workspace: "a1", title: "研发", role: "admin" }, { workspace: "b1", title: "产品", role: "member" }],
  clients: [{ id: 7, name: "电脑", workspaces: ["b1", "a1"] }],
  tokens: [],
};
describe("跨团队人员管理", () => {
  it("查看所有团队角色，重签只提交默认团队和已登记的接入端", async () => {
    mocks.api.mockImplementation(async (path: string) => path === "/api/settings" ? {} : details);
    mocks.send.mockResolvedValue({ jti: "jti", token: "example-once", exp: 4102444800 });
    show(<CrossClientsDrawer person="alex" onClose={() => undefined} />);
    expect(await screen.findByText("研发")).toBeInTheDocument();
    expect(screen.getByText("产品")).toBeInTheDocument();
    fireEvent.click(screen.getByText(/重\s*签/));
    fireEvent.click(await screen.findByText("确认签发"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", "/api/people/alex/cross-clients",
      { client_id: 7, workspace: "b1", hours: 24 }));
    expect(await screen.findByText("example-once")).toBeInTheDocument();
    fireEvent.click(screen.getByText("我已保存"));
    await waitFor(() => expect(screen.queryByText("example-once")).not.toBeInTheDocument());
  });

  it("移出团队后阻止按旧的接入范围重新签发", async () => {
    mocks.api.mockResolvedValue({ ...details, memberships: details.memberships.slice(0, 1) });
    show(<CrossClientsDrawer person="alex" onClose={() => undefined} />);
    expect(await screen.findByText("请重新选择团队")).toBeInTheDocument();
    expect(screen.getByText("签发跨团队令牌").closest("button")).toBeDisabled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
