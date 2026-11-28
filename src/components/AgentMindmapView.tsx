import { Check, Code2, Copy, Download, Network } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { AgentMindmap, AgentMindmapCategory } from '../types/reqlens';
import { triggerTextDownload } from '../utils/pdfParser';
import { exportSvgElementAsPng } from './AgentChartView';

interface AgentMindmapViewProps {
  mindmap: AgentMindmap;
  onJumpToLines?: (lines: number[]) => void;
}

const CATEGORY_STYLE: Record<
  AgentMindmapCategory,
  { tag: string; stroke: string; fillDark: string; fillLight: string; textHex: string }
> = {
  root: {
    tag: 'ROOT',
    stroke: '#6366F1',
    fillDark: '#1A2444',
    fillLight: '#EEF2FF',
    textHex: '#A5B4FC',
  },
  requirement: {
    tag: 'REQ',
    stroke: '#0284C7',
    fillDark: '#102A43',
    fillLight: '#E0F2FE',
    textHex: '#38BDF8',
  },
  conflict: {
    tag: 'CONFLICT',
    stroke: '#E11D48',
    fillDark: '#361826',
    fillLight: '#FFE4E6',
    textHex: '#FB7185',
  },
  gap: {
    tag: 'GAP',
    stroke: '#D97706',
    fillDark: '#332614',
    fillLight: '#FEF3C7',
    textHex: '#FBBF24',
  },
  open_question: {
    tag: 'QUESTION',
    stroke: '#6366F1',
    fillDark: '#1D2542',
    fillLight: '#EEF2FF',
    textHex: '#818CF8',
  },
  stakeholder: {
    tag: 'STAKEHOLDER',
    stroke: '#059669',
    fillDark: '#112E26',
    fillLight: '#D1FAE5',
    textHex: '#34D399',
  },
  topic: {
    tag: 'SOURCE',
    stroke: '#64748B',
    fillDark: '#172138',
    fillLight: '#EBF0F7',
    textHex: '#CBD5E1',
  },
};

function truncateLabel(raw: string, max = 32): string {
  if (raw.length <= max) return raw;
  return `${raw.slice(0, max - 1)}…`;
}

export function AgentMindmapView({ mindmap, onJumpToLines }: AgentMindmapViewProps) {
  const [viewMode, setViewMode] = useState<'visual' | 'mermaid'>('visual');
  const [copied, setCopied] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const layout = useMemo(() => {
    const nodes = mindmap.nodes.slice(0, 18);
    if (nodes.length === 0) {
      return { width: 720, height: 220, positioned: [], edges: [] };
    }

    const root = nodes.find((n) => n.category === 'root') ?? nodes[0];
    const children = nodes.filter((n) => n.id !== root.id);

    const col1: typeof children = [];
    const col2: typeof children = [];
    children.forEach((child, idx) => {
      if (idx < 7) col1.push(child);
      else col2.push(child);
    });

    const nodeW = 212;
    const nodeH = 56;
    const rowGap = 16;
    const maxRows = Math.max(col1.length, col2.length, 1);
    const height = Math.max(240, maxRows * (nodeH + rowGap) + 48);
    const hasCol2 = col2.length > 0;
    const width = hasCol2 ? 780 : 540;

    const coords = new Map<string, { x: number; y: number }>();
    const rootX = 24;
    const rootY = Math.round(height / 2 - nodeH / 2);
    coords.set(root.id, { x: rootX, y: rootY });

    const placeCol = (list: typeof children, x: number) => {
      const totalH = list.length * nodeH + Math.max(0, list.length - 1) * rowGap;
      const startY = Math.round((height - totalH) / 2);
      list.forEach((item, idx) => {
        coords.set(item.id, { x, y: startY + idx * (nodeH + rowGap) });
      });
    };

    placeCol(col1, 290);
    if (hasCol2) {
      placeCol(col2, 545);
    }

    const positioned = nodes
      .map((node) => {
        const pos = coords.get(node.id);
        return pos ? { node, ...pos } : null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const edges =
      mindmap.edges.length > 0
        ? mindmap.edges
            .map((e) => {
              const fromPos = coords.get(e.from);
              const toPos = coords.get(e.to);
              return fromPos && toPos ? { ...e, fromPos, toPos } : null;
            })
            .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
        : children
            .map((child) => {
              const fromPos = coords.get(root.id);
              const toPos = coords.get(child.id);
              return fromPos && toPos
                ? { from: root.id, to: child.id, fromPos, toPos }
                : null;
            })
            .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    return { width, height, nodeW, nodeH, positioned, edges };
  }, [mindmap]);

  const handleCopyMermaid = async () => {
    try {
      await navigator.clipboard.writeText(mindmap.mermaid);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgRef.current);
    const safeName = mindmap.title.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) || 'mindmap';
    triggerTextDownload(svgString, `${safeName}_ReqLens_Mindmap.svg`, 'image/svg+xml');
  };

  const handleDownloadPng = () => {
    if (!svgRef.current) return;
    const safeName = mindmap.title.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) || 'mindmap';
    exportSvgElementAsPng(svgRef.current, `${safeName}_ReqLens_Mindmap`);
  };

  return (
    <div className="mt-3 rounded-xl border border-[var(--border-hairline)] bg-[#F8FAFC] dark:bg-[#0E1422] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Network className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8] shrink-0" />
          <span className="text-xs font-semibold truncate">{mindmap.title}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded-lg border border-[var(--border-hairline)] bg-[#EBF0F7] dark:bg-[#131B2E] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode('visual')}
              className={`min-h-[30px] sm:min-h-0 rounded-md px-2 py-1 font-medium cursor-pointer transition-colors ${
                viewMode === 'visual'
                  ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#0F172A] dark:text-[#F1F5F9]'
                  : 'text-[#475569] dark:text-[#94A3B8]'
              }`}
            >
              Visual
            </button>
            <button
              type="button"
              onClick={() => setViewMode('mermaid')}
              className={`min-h-[30px] sm:min-h-0 rounded-md px-2 py-1 font-medium cursor-pointer transition-colors inline-flex items-center gap-1 ${
                viewMode === 'mermaid'
                  ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#0F172A] dark:text-[#F1F5F9]'
                  : 'text-[#475569] dark:text-[#94A3B8]'
              }`}
            >
              <Code2 className="h-3 w-3" />
              <span>Mermaid</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyMermaid()}
            className="inline-flex min-h-[34px] sm:min-h-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] font-medium hover:bg-[#EBF0F7] dark:hover:bg-[#1B2640] cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-[#16A34A]" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          {viewMode === 'visual' && (
            <>
              <button
                type="button"
                onClick={handleDownloadPng}
                className="inline-flex min-h-[34px] sm:min-h-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] font-medium hover:bg-[#EBF0F7] dark:hover:bg-[#1B2640] cursor-pointer"
              >
                <Download className="h-3 w-3" />
                <span>PNG Image</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="inline-flex min-h-[34px] sm:min-h-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] font-medium hover:bg-[#EBF0F7] dark:hover:bg-[#1B2640] cursor-pointer"
              >
                <Download className="h-3 w-3" />
                <span>SVG</span>
              </button>
            </>
          )}
        </div>
      </div>

      {viewMode === 'visual' ? (
        <div className="overflow-x-auto no-scrollbar p-3">
          <p className="mb-1.5 text-[10px] font-medium text-[#475569] dark:text-[#94A3B8] sm:hidden">
            Swipe mindmap horizontally →
          </p>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="w-full min-w-[540px] h-auto select-none"
            role="img"
            aria-label={`Visual mindmap: ${mindmap.title}`}
          >
            {layout.edges.map((edge, idx) => {
              const x1 = edge.fromPos.x + (layout.nodeW || 212);
              const y1 = edge.fromPos.y + (layout.nodeH || 56) / 2;
              const x2 = edge.toPos.x;
              const y2 = edge.toPos.y + (layout.nodeH || 56) / 2;
              const cx = (x1 + x2) / 2;
              return (
                <path
                  key={`${edge.from}-${edge.to}-${idx}`}
                  d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke="rgba(148, 163, 184, 0.45)"
                  strokeWidth="1.5"
                />
              );
            })}

            {layout.positioned.map(({ node, x, y }) => {
              const style = CATEGORY_STYLE[node.category] ?? CATEGORY_STYLE.topic;
              const lineSummary =
                node.sourceLines.length > 0
                  ? node.sourceLines.map((n) => `L${n}`).join(', ')
                  : 'General';
              const clickable = node.sourceLines.length > 0 && Boolean(onJumpToLines);

              return (
                <g
                  key={node.id}
                  transform={`translate(${x}, ${y})`}
                  onClick={() => {
                    if (clickable && onJumpToLines) {
                      onJumpToLines(node.sourceLines);
                    }
                  }}
                  style={{ cursor: clickable ? 'pointer' : 'default' }}
                >
                  <rect
                    width={layout.nodeW || 212}
                    height={layout.nodeH || 56}
                    rx={12}
                    fill={style.fillDark}
                    fillOpacity={0.94}
                    stroke={style.stroke}
                    strokeWidth={node.category === 'root' ? 1.8 : 1.1}
                  />
                  <text
                    x={12}
                    y={19}
                    fontSize={9.5}
                    fontWeight={700}
                    letterSpacing={0.5}
                    fill={style.textHex}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {style.tag} · {truncateLabel(lineSummary, 18)}
                  </text>
                  <text
                    x={12}
                    y={39}
                    fontSize={12}
                    fontWeight={600}
                    fill="#F1F5F9"
                    fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                  >
                    {truncateLabel(node.label, 28)}
                  </text>
                </g>
              );
            })}
          </svg>
          <p className="mt-1.5 text-[11px] text-[#475569] dark:text-[#94A3B8]">
            Click any grounded node with L-references to jump directly to those lines.
          </p>
        </div>
      ) : (
        <pre className="overflow-x-auto p-3.5 text-xs font-mono text-[#0F172A] dark:text-[#E0E7FF] leading-relaxed">
          {mindmap.mermaid}
        </pre>
      )}
    </div>
  );
}
