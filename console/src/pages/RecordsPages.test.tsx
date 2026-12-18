import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "antd";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { RecordsPage, SharesPage } from "./RecordsPages";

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

describe("记录与共享审批", () => {
  it("按人筛选，切换记录游标，并在当前库归档选中的记录", async () => {
    const record = { id: "r1", person: "alex", text: "订单已付款", occurredAt: 1760000000, sourceType: "sms", status: "active" };
    mocks.api.mockImplementation(async (path: string) => path.includes("cursor=") ?
      { records: [{ ...record, id: "r2", text: "包裹已送达" }] } : { records: [record], cursor: "next" });
    mocks.send.mockResolvedValue({ archived: 1 });
    show(<RecordsPage base="/api/personal" />);
    await screen.findByText("订单已付款");
    const search = screen.getByRole("searchbox", { name: "筛选所属人" });
    fireEvent.change(search, { target: { value: "alex" } });
    fireEvent.click(screen.getByRole("button", { name: "search" }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith("/api/personal/records?person=alex"));
    const nextPage = screen.getByRole("button", { name: "下一页" });
    await waitFor(() => expect(nextPage).toBeEnabled());
    fireEvent.click(nextPage);
    const next = await screen.findByText("包裹已送达");
    expect(mocks.api).toHaveBeenCalledWith("/api/personal/records?person=alex&cursor=next");
    fireEvent.click(within(next.closest("tr")!).getByRole("checkbox"));
    fireEvent.click(screen.getByText("归档选中记录"));
    fireEvent.click(await screen.findByText("确认归档"));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", "/api/personal/records/archive", { ids: ["r2"] }));
    expect(await screen.findByText("订单已付款")).toBeInTheDocument();
  }, 15000);

  it.each([["通过共享", "确认通过", "approve"], ["拒绝共享", "确认拒绝", "reject"]])(
    "只提交当前团队中选定的共享申请：%s", async (button, confirm, action) => {
      mocks.api.mockResolvedValue({ shares: [{ id: "s1", person: "alex", content: "周五前交付", reason: "团队约定", status: "open" }] });
      mocks.send.mockResolvedValue({ status: action === "approve" ? "shared" : "rejected" });
      show(<SharesPage base="/api/workspaces/a" />);
      expect(await screen.findByText("周五前交付")).toBeInTheDocument();
      fireEvent.click(screen.getByText(button));
      fireEvent.click(await screen.findByText(confirm));
      await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", "/api/workspaces/a/shares/" + action, { id: "s1" }));
      expect(mocks.api).toHaveBeenCalledWith("/api/workspaces/a/shares");
    });
});
