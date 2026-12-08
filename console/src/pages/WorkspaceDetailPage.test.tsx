import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "antd";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ApproveResult, Experience } from "../api/types";

// 抽屉读哪一条、通过时发给平台什么，都换成手工给的：要查的是勾选框、发出去的请求和弹出的提示。
const mocks = vi.hoisted(() => ({ send: vi.fn(), experience: undefined as Partial<Experience> | undefined }));
vi.mock("../api/client", async importOriginal => ({
  ...(await importOriginal<typeof import("../api/client")>()),
  send: mocks.send,
}));
vi.mock("../components/common", async importOriginal => ({
  ...(await importOriginal<typeof import("../components/common")>()),
  useAdmin: <T,>(_key: string, _path: string) => ({ data: mocks.experience as T | undefined, error: null, refetch: () => Promise.resolve() }),
}));
import { approveNotice, ExperienceDrawer } from "./WorkspaceDetailPage";

afterEach(() => { cleanup(); mocks.send.mockReset(); });

// 抽屉打开时会带着伪元素参数调 getComputedStyle 量滚动条，jsdom 没有实现这种调用，会打一串“未实现”。
beforeAll(() => {
  const computed = window.getComputedStyle;
  window.getComputedStyle = element => computed(element);
});

const pending: Experience = { id: "exp-1", name: "部署", person: "zhangsan", status: "pending", content: "# 部署\n先检查环境" };
const approvePath = "/api/workspaces/alpha/experiences/exp-1/approve";

const wrap = (itemId: string) => <QueryClientProvider client={new QueryClient()}><App>
  <ExperienceDrawer base="/api/workspaces/alpha" itemId={itemId} onClose={() => undefined} />
</App></QueryClientProvider>;

function open(itemId = "exp-1") {
  return render(wrap(itemId));
}

/** 点抽屉上的「通过」，再点确认框里的「通过」。两个按钮同名，确认框里的那个在浮层里。 */
async function confirmApprove() {
  fireEvent.click(screen.getByRole("button", { name: /通\s*过/ }));
  const ok = await waitFor(() => {
    const button = document.querySelector<HTMLElement>(".ant-popconfirm .ant-btn-primary");
    if (!button) throw new Error("确认框还没有出来");
    return button;
  });
  fireEvent.click(ok);
}

describe("what the operator is told after passing an experience", () => {
  it("names the skill when one was published and only says it passed otherwise", () => {
    expect(approveNotice({ ok: true, skill: { published: true, name: "deploy-service" } }))
      .toBe("已通过，这条经验成为团队记忆，并发布为技能 deploy-service");
    // 记忆服务的版本较旧：回答里没有 skill。
    expect(approveNotice({ ok: true })).toBe("已通过，这条经验成为团队记忆");
    // 平台上取消了勾选。
    expect(approveNotice({ ok: true, skill: { published: false, skipped: true } })).toBe("已通过，这条经验成为团队记忆");
  });

  it("warns when the experience passed but the skill was not written", () => {
    expect(approveNotice({ ok: true, skill: { published: false, reason: "OSError: 磁盘已满" } }))
      .toEqual({ text: "已通过，这条经验成为团队记忆；技能没有写成：OSError: 磁盘已满", warning: true });
    expect(approveNotice({ ok: true, skill: { published: false } })).toEqual({
      text: "已通过，这条经验成为团队记忆；技能没有写成：记忆服务没有说明原因", warning: true,
    });
  });
});

describe("passing an experience from the drawer", () => {
  it("publishes it as a team skill by default and names the skill afterwards", async () => {
    mocks.experience = pending;
    mocks.send.mockResolvedValue({ ok: true, status: "approved", layer: "team", skill: { published: true, name: "deploy-service" } } satisfies ApproveResult);
    open();
    const box = await screen.findByRole("checkbox", { name: /同时写入团队技能库/ }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    await confirmApprove();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", approvePath, { publishSkill: true }));
    expect(await screen.findByText("已通过，这条经验成为团队记忆，并发布为技能 deploy-service")).toBeInTheDocument();
  });

  it("only passes it when the box is unticked, and starts ticked again for the next one", async () => {
    mocks.experience = pending;
    mocks.send.mockResolvedValue({ ok: true, status: "approved", layer: "team", skill: { published: false, skipped: true } } satisfies ApproveResult);
    const view = open();
    fireEvent.click(await screen.findByRole("checkbox", { name: /同时写入团队技能库/ }));
    await confirmApprove();
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith("POST", approvePath, { publishSkill: false }));
    // 上一次取消的勾选不会带到下一条上。
    mocks.experience = { ...pending, id: "exp-2" };
    view.rerender(wrap("exp-2"));
    expect((await screen.findByRole("checkbox", { name: /同时写入团队技能库/ }) as HTMLInputElement).checked).toBe(true);
  });

  it("shows the reason when the skill could not be written", async () => {
    mocks.experience = pending;
    mocks.send.mockResolvedValue({ ok: true, status: "approved", layer: "team", skill: { published: false, reason: "OSError: 磁盘已满" } } satisfies ApproveResult);
    open();
    await confirmApprove();
    const notice = await screen.findByText("已通过，这条经验成为团队记忆；技能没有写成：OSError: 磁盘已满");
    expect(notice.closest(".ant-message-warning")).not.toBeNull();
  });

  it("shows which version it replaced and which skill a passed one was published as", async () => {
    mocks.experience = { ...pending, supersedes: "exp-0" };
    const first = open();
    expect(await screen.findByText(/这一版替换了旧版/)).toBeInTheDocument();
    expect(screen.getByText("exp-0")).toBeInTheDocument();
    first.unmount();
    cleanup();
    mocks.experience = { ...pending, id: "exp-9", status: "approved", skillName: "deploy-service" };
    open();
    expect(await screen.findByText("deploy-service")).toBeInTheDocument();
    // 已通过的经验没有可改的地方。
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /通\s*过/ })).not.toBeInTheDocument();
  });
});
