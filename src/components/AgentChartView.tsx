import { BarChart3, Download } from 'lucide-react';
import { useRef } from 'react';
import type { AgentVisualChart } from '../types/reqlens';
import { triggerTextDownload } from '../utils/pdfParser';

interface AgentChartViewProps {
  chart: AgentVisualChart;
  onJumpToLines?: (lines: number[]) => void;
}

const BAR_COLORS = ['#6366F1', '#38BDF8', '#10B981', '#F59E0B', '#F43F5E', '#818CF8'];

function truncateText(raw: string, max = 26): string {
  return raw.length <= max ? raw : `${raw.slice(0, max - 1)}…`;
}

export function exportSvgElementAsPng(svgEl: SVGSVGElement, fileBaseName: string): void {
  const serializer = new XMLSerializer();
  const svgStr = serializer.serializeToString(svgEl);
  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const viewBox = svgEl.viewBox.baseVal;
    const width = (viewBox && viewBox.width ? viewBox.width : svgEl.clientWidth || 720) * 2;
    const height = (viewBox && viewBox.height ? viewBox.height : svgEl.clientHeight || 320) * 2;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0E1422';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((pngBlob) => {
        if (pngBlob) {
          const pngUrl = URL.createObjectURL(pngBlob);
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = `${fileBaseName}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
        }
      }, 'image/png');
    }
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

export function AgentChartView({ chart, onJumpToLines }: AgentChartViewProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const items = chart.items.slice(0, 12);
  const maxVal = Math.max(...items.map((it) => it.value), 1);

  const rowH = 38;
  const topPad = 40;
  const width = 680;
  const height = Math.max(150, topPad + items.length * rowH + 20);
  const barStartX = 210;
  const maxBarW = 340;
  const safeFileBase =
    chart.title.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 50) || 'reqlens_chart';

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    triggerTextDownload(
      serializer.serializeToString(svgRef.current),
      `${safeFileBase}_ReqLens_Chart.svg`,
      'image/svg+xml',
    );
  };

  const handleDownloadPng = () => {
    if (!svgRef.current) return;
    exportSvgElementAsPng(svgRef.current, `${safeFileBase}_ReqLens_Chart`);
  };

  return (
    <div className="mt-3 rounded-xl border border-[var(--border-hairline)] bg-[#F8FAFC] dark:bg-[#0E1422] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3 className="h-3.5 w-3.5 text-[#4F46E5] dark:text-[#818CF8] shrink-0" />
          <span className="text-xs font-semibold truncate">{chart.title}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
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
        </div>
      </div>

      <div className="overflow-x-auto no-scrollbar p-3">
        <p className="mb-1.5 text-[10px] font-medium text-[#475569] dark:text-[#94A3B8] sm:hidden">
          Swipe diagram horizontally →
        </p>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[520px] h-auto select-none"
          role="img"
          aria-label={chart.title}
        >
          <rect width={width} height={height} rx={10} fill="#0E1422" />
          <text
            x={16}
            y={24}
            fontSize={12}
            fontWeight={700}
            fill="#F1F5F9"
            fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
          >
            {truncateText(chart.title, 64)}
          </text>

          {items.map((item, idx) => {
            const y = topPad + idx * rowH;
            const barW = Math.max(8, Math.round((item.value / maxVal) * maxBarW));
            const color = BAR_COLORS[idx % BAR_COLORS.length];
            const clickable = item.sourceLines.length > 0 && Boolean(onJumpToLines);
            const lText =
              item.sourceLines.length > 0
                ? item.sourceLines.map((n) => `L${n}`).join(',')
                : '';

            return (
              <g
                key={`${item.label}-${idx}`}
                onClick={() => {
                  if (clickable && onJumpToLines) onJumpToLines(item.sourceLines);
                }}
                style={{ cursor: clickable ? 'pointer' : 'default' }}
              >
                <text
                  x={16}
                  y={y + 20}
                  fontSize={11.5}
                  fontWeight={600}
                  fill="#E0E7FF"
                  fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                >
                  {truncateText(item.label, 26)}
                </text>
                <rect
                  x={barStartX}
                  y={y + 6}
                  width={maxBarW}
                  height={18}
                  rx={6}
                  fill="#172138"
                />
                <rect
                  x={barStartX}
                  y={y + 6}
                  width={barW}
                  height={18}
                  rx={6}
                  fill={color}
                />
                <text
                  x={barStartX + maxBarW + 12}
                  y={y + 19}
                  fontSize={11}
                  fontWeight={700}
                  fill="#38BDF8"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {item.value}
                  {item.unit ? ` ${item.unit}` : ''}
                  {lText ? ` · ${truncateText(lText, 12)}` : ''}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
