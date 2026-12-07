import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button, Typography } from "antd";
import { ChevronDown, ChevronUp, Maximize2, Minus, Plus } from "lucide-react";
import type { WholeGraph as WholeGraphData } from "../api/types";
import { edgePoint, GRAPH_HEIGHT, GRAPH_WIDTH, layoutGraph, nodeLabel, typeColors, type EdgeLabel, type LaidEdge } from "./graphLayout";

interface View { x: number; y: number; k: number }
interface Drag { px: number; py: number; x: number; y: number; moved: boolean }
const HOME: View = { x: 0, y: 0, k: 1 };
const MIN_ZOOM = 0.5, MAX_ZOOM = 4;
const LABEL_HEIGHT = 14;

interface Props {
  graph: WholeGraphData;
  /** 各类实体有多少个，决定每种类型的颜色，和上面标签栏里的颜色一致。 */
  counts: Record<string, number>;
  selected: string;
  onSelect: (id: string) => void;
}

/**
 * 图谱全图。点实体选中它，它的直接关系会高亮；滚轮缩放，按住空白处拖动平移，点空白处取消选中。
 * 布局是纯计算（graphLayout.ts），这里只负责画出来和处理交互。
 */
export function WholeGraph({ graph, counts, selected, onSelect }: Props) {
  const [hovered, setHovered] = useState("");
  const [view, setView] = useState<View>(HOME);
  const element = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  // React 的 useId 里带冒号，不能直接写进 url(#…)。
  const marker = useId().replace(/:/g, "");
  const layout = useMemo(() => layoutGraph(graph), [graph]);
  const colors = useMemo(() => typeColors(counts), [counts]);
  const names = useMemo(() => new Map(layout.nodes.map(node => [node.id, node.label])), [layout]);
  const placed = useMemo(() => new Set(layout.labels.map(label => label.edge)), [layout]);

  useEffect(() => { setView(HOME); }, [graph]);

  const zoom = (clientX: number, clientY: number, factor: number) => {
    const box = element.current?.getBoundingClientRect();
    if (!box?.width) return;
    // SVG 按宽度等比缩放，鼠标位置换算成 viewBox 坐标。
    const mx = (clientX - box.left) * (GRAPH_WIDTH / box.width), my = (clientY - box.top) * (GRAPH_WIDTH / box.width);
    setView(current => {
      const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current.k * factor));
      // 让鼠标指着的那一点在缩放前后不动。
      return { k, x: mx - (mx - current.x) * (k / current.k), y: my - (my - current.y) * (k / current.k) };
    });
  };

  useEffect(() => {
    // React 的 onWheel 是被动监听，拦不住页面跟着滚；缩放时要自己 preventDefault，所以单独挂。
    const node = element.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoom(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.0015));
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
    // zoom 只读 ref、只调 setView，挂一次就够。
  }, []);

  /** 面板中心的屏幕坐标；按一下放大、缩小，就围着这个点缩放。 */
  const zoomHere = (factor: number) => {
    const box = element.current?.getBoundingClientRect();
    if (box?.width) zoom(box.left + box.width / 2, box.top + box.height / 2, factor);
  };

  const focus = hovered || selected;
  const touches = (edge: LaidEdge) => edge.source === focus || edge.target === focus;
  const near = new Set<string>();
  if (focus) for (const edge of layout.edges) if (touches(edge)) near.add(edge.source === focus ? edge.target : edge.source);
  const state = (index: number) => focus ? (touches(layout.edges[index]) ? " is-on" : " is-off") : "";

  // 放不下的关系名平时不写；和选中、悬停的实体相连时写在线的中点。
  const extra: EdgeLabel[] = [];
  if (focus) layout.edges.forEach((edge, index) => {
    if (!placed.has(index) && touches(edge)) {
      const [x, y] = edge.loop ? [edge.cx, edge.cy] : edgePoint(edge, 0.5);
      extra.push({ edge: index, x, y, text: edge.relation });
    }
  });
  const relation = (label: EdgeLabel) => <text key={`relation-${label.edge}`} className={`wg-relation${state(label.edge)}`} x={label.x} y={label.y}
    textAnchor="middle" dominantBaseline="central">{label.text}</text>;

  return <div className="whole-graph-body">
    <div className="whole-graph-tools">
      <Button size="small" icon={<Plus />} aria-label="放大" title="放大" onClick={() => zoomHere(1.3)} />
      <Button size="small" icon={<Minus />} aria-label="缩小" title="缩小" onClick={() => zoomHere(1 / 1.3)} />
      <Button size="small" icon={<Maximize2 />} title="回到整张图" onClick={() => setView(HOME)}>复位</Button>
    </div>
    <svg ref={element} className="whole-graph" viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`} role="group" aria-label="图谱全图"
      onPointerDown={event => {
        if (event.button !== 0 || (event.target as Element).closest(".wg-node")) return;
        drag.current = { px: event.clientX, py: event.clientY, x: view.x, y: view.y, moved: false };
        // 拖出面板也继续跟着走；测试环境没有这个方法。
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={event => {
        const start = drag.current, box = event.currentTarget.getBoundingClientRect();
        if (!start || !box.width) return;
        if (Math.hypot(event.clientX - start.px, event.clientY - start.py) > 4) start.moved = true;
        if (!start.moved) return;
        const scale = GRAPH_WIDTH / box.width;
        setView({ ...view, x: start.x + (event.clientX - start.px) * scale, y: start.y + (event.clientY - start.py) * scale });
      }}
      onPointerUp={() => {
        const start = drag.current;
        drag.current = null;
        // 按下没拖动，就是点了一下空白处：取消选中。
        if (start && !start.moved) onSelect("");
      }}
      onPointerCancel={() => { drag.current = null; }}>
      <defs>
        <marker id={`${marker}-arrow`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path className="wg-arrow" d="M0,0.8 L10,5 L0,9.2 Z" /></marker>
        <marker id={`${marker}-arrow-on`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path className="wg-arrow-on" d="M0,0.8 L10,5 L0,9.2 Z" /></marker>
      </defs>
      <rect className="wg-hit" width={GRAPH_WIDTH} height={GRAPH_HEIGHT} />
      <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
        {layout.edges.map((edge, index) => <path key={index} className={`wg-edge${state(index)}`}
          d={edge.straight ? `M${edge.x1},${edge.y1} L${edge.x2},${edge.y2}` : `M${edge.x1},${edge.y1} Q${edge.cx},${edge.cy} ${edge.x2},${edge.y2}`}
          markerEnd={`url(#${marker}-arrow${focus && touches(edge) ? "-on" : ""})`}>
          <title>{`${names.get(edge.source) ?? edge.source} → ${edge.relation} → ${names.get(edge.target) ?? edge.target}`}</title>
        </path>)}
        {layout.labels.map(relation)}
        {extra.map(relation)}
        {layout.nodes.map(node => {
          const isFocus = node.id === focus, beside = near.has(node.id);
          const spot = nodeLabel(node);
          return <g key={node.id} className={`wg-node${node.id === selected ? " is-selected" : ""}${focus && !isFocus && !beside ? " is-off" : ""}`}
            role="button" tabIndex={0} aria-label={`${node.label}，${node.type}`}
            onClick={() => onSelect(node.id)}
            onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(node.id); } }}
            onPointerEnter={() => setHovered(node.id)} onPointerLeave={() => setHovered("")}>
            <title>{`${node.label}\n${node.type} · ${node.degree ? `${node.degree} 条关系` : "还没有关系"}`}</title>
            {isFocus ? <circle className="wg-ring" cx={node.x} cy={node.y} r={node.r + 5} /> : null}
            <circle className="wg-dot" cx={node.x} cy={node.y} r={node.r} style={{ fill: colors[node.type] ?? "#64748B" }} />
            {/* 实体太多时不写名称，只写选中、悬停的和它们连着的；孤立的实体总写，不然不知道它是什么。 */}
            {layout.showNames || node.degree === 0 || isFocus || beside
              ? <text className="wg-name" x={spot.x} y={spot.y + (spot.anchor === "middle" ? LABEL_HEIGHT / 2 : 0)} textAnchor={spot.anchor} dominantBaseline="central">{node.name}</text>
              : null}
          </g>;
        })}
      </g>
    </svg>
  </div>;
}

interface CardProps {
  graph: WholeGraphData;
  /** 库里一共有多少实体、关系。图被截短时写在说明里。 */
  total: { nodes: number; edges: number };
  counts: Record<string, number>;
  selected: string;
  onSelect: (id: string) => void;
  /** 折叠状态由图谱页拿着：搜索和选实体会让下面这一块整块重建，记在面板自己身上会一选实体就展开。 */
  folded: boolean;
  onFold: (folded: boolean) => void;
}

/**
 * 图谱页的「全图」面板，默认展开，可以收起。收起只是不显示，图还留着，展开后不用重画，
 * 缩放、平移的位置和收起前一样。
 */
export function WholeGraphCard({ graph, total, counts, selected, onSelect, folded, onFold }: CardProps) {
  const body = useId();
  return <div className="whole-graph-card">
    <div className="whole-graph-head">
      <strong>全图</strong>
      <Typography.Text type="secondary">{graph.truncated
        ? `共 ${total.nodes} 个实体、${total.edges} 条关系，图中是连接最多的 ${graph.nodes.length} 个实体。`
        : "点一个实体，看它连着什么。"}</Typography.Text>
      <span className="spacer" />
      {folded ? null : <Typography.Text type="secondary">滚轮缩放，拖动平移</Typography.Text>}
      <Button size="small" type="text" className="whole-graph-toggle" aria-expanded={!folded} aria-controls={body}
        icon={folded ? <ChevronDown /> : <ChevronUp />} onClick={() => onFold(!folded)}>{folded ? "展开" : "收起"}</Button>
    </div>
    <div id={body} className="whole-graph-fold" hidden={folded}>
      <WholeGraph graph={graph} counts={counts} selected={selected} onSelect={onSelect} />
    </div>
  </div>;
}
