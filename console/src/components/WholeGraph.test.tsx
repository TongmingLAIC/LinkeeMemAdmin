import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WholeGraph as WholeGraphData } from "../api/types";
import { WholeGraph } from "./WholeGraph";

const graph = (count = 3, relations = [[0, 1], [1, 2]] as [number, number][]): WholeGraphData => ({
  nodes: Array.from({ length: count }, (_, index) => ({ id: `n${index}`, label: `实体${index}`, type: index ? "机构" : "人物" })),
  edges: relations.map(([source, target], index) => ({ source: `n${source}`, target: `n${target}`, relation: `关系${index}`, weight: 1 })),
  truncated: false,
});

// vitest 不自动卸载上一轮渲染的页面，不清理的话下一轮会找到两个同名元素。
afterEach(cleanup);

const svg = () => screen.getByRole("group", { name: "图谱全图" });
const classes = (selector: string) => [...svg().querySelectorAll(selector)].map(node => node.getAttribute("class") ?? "");
const names = () => [...svg().querySelectorAll(".wg-name")].map(node => node.textContent);

describe("whole graph", () => {
  it("draws every entity, relation and relation name", () => {
    render(<WholeGraph graph={graph()} counts={{ 人物: 1, 机构: 2 }} selected="" onSelect={() => undefined} />);
    expect(svg().querySelectorAll(".wg-node")).toHaveLength(3);
    expect(svg().querySelectorAll(".wg-edge")).toHaveLength(2);
    expect(names()).toEqual(["实体0", "实体1", "实体2"]);
    expect([...svg().querySelectorAll(".wg-relation")].map(node => node.textContent)).toEqual(["关系0", "关系1"]);
    // 每个实体都能用键盘选中，读屏软件读得出名字和类型。
    expect(screen.getByRole("button", { name: "实体1，机构" })).toBeInTheDocument();
  });

  it("selects an entity when it is clicked and clears the selection from the background", () => {
    const onSelect = vi.fn();
    render(<WholeGraph graph={graph()} counts={{ 人物: 1, 机构: 2 }} selected="" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: "实体2，机构" }));
    expect(onSelect).toHaveBeenLastCalledWith("n2");
    // 按下空白处没有拖动，就是点了一下空白。测试环境没有 PointerEvent，用鼠标事件带上 pointerId 代替。
    const pointer = (type: string, target: Element) => {
      const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: 5, clientY: 5 });
      Object.defineProperty(event, "pointerId", { value: 1 });
      fireEvent(target, event);
    };
    pointer("pointerdown", svg().querySelector(".wg-hit")!);
    pointer("pointerup", svg());
    expect(onSelect).toHaveBeenLastCalledWith("");
  });

  it("highlights the relations of the selected entity and names the ones that had no room", () => {
    const data = graph(4, [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2]]);
    const { rerender } = render(<WholeGraph graph={data} counts={{ 人物: 1, 机构: 3 }} selected="" onSelect={() => undefined} />);
    expect(classes(".wg-edge").every(name => !name.includes("is-on") && !name.includes("is-off"))).toBe(true);
    rerender(<WholeGraph graph={data} counts={{ 人物: 1, 机构: 3 }} selected="n1" onSelect={() => undefined} />);
    // 连着 n1 的两条高亮，其余变淡。
    expect(classes(".wg-edge").filter(name => name.includes("is-on"))).toHaveLength(2);
    expect(classes(".wg-edge").filter(name => name.includes("is-off"))).toHaveLength(3);
    expect(classes(".wg-node").filter(name => name.includes("is-selected"))).toHaveLength(1);
  });

  it("hides names on a crowded graph except around the selection", () => {
    const nodes = Array.from({ length: 80 }, (_, index) => ({ id: `n${index}`, label: `实体${index}`, type: "人物" }));
    const edges = Array.from({ length: 79 }, (_, index) => ({ source: `n${index}`, target: `n${index + 1}`, relation: "下一步", weight: 1 }));
    const data = { nodes, edges, truncated: false };
    const { rerender } = render(<WholeGraph graph={data} counts={{ 人物: 80 }} selected="" onSelect={() => undefined} />);
    expect(names()).toEqual([]);
    rerender(<WholeGraph graph={data} counts={{ 人物: 80 }} selected="n40" onSelect={() => undefined} />);
    // 选中那个和它两边的邻居。
    expect(names()).toEqual(["实体39", "实体40", "实体41"]);
  });

  it("still draws when a type is missing from the counts", () => {
    render(<WholeGraph graph={graph()} counts={{}} selected="" onSelect={() => undefined} />);
    expect(svg().querySelectorAll(".wg-dot")).toHaveLength(3);
  });
});
