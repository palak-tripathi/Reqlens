import { Download, Image as ImageIcon } from 'lucide-react';
import { useRef } from 'react';
import type { AgentVisualScene } from '../types/reqlens';
import { triggerTextDownload } from '../utils/pdfParser';
import { exportSvgElementAsPng } from './AgentChartView';

interface AgentVisualImageViewProps {
  scene: AgentVisualScene;
  onJumpToLines?: (lines: number[]) => void;
}

function clampLabel(raw: string | undefined, max: number): string {
  if (!raw) return '';
  return raw.length <= max ? raw : `${raw.slice(0, max - 1)}…`;
}

export function AgentVisualImageView({ scene, onJumpToLines }: AgentVisualImageViewProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const safeBase =
    scene.title.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 50) || 'reqlens_visual';

  const handleDownloadPng = () => {
    if (!svgRef.current) return;
    exportSvgElementAsPng(svgRef.current, `${safeBase}_ReqLens_Image`);
  };

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    triggerTextDownload(
      serializer.serializeToString(svgRef.current),
      `${safeBase}_ReqLens_Image.svg`,
      'image/svg+xml',
    );
  };

  return (
    <div className="mt-3 rounded-xl border border-[var(--border-hairline)] bg-[#F8FAFC] dark:bg-[#0E1422] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <ImageIcon className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8] shrink-0" />
          <span className="text-xs font-semibold truncate">{scene.title}</span>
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
          Swipe visual horizontally →
        </p>
        <svg
          ref={svgRef}
          viewBox="0 0 800 480"
          className="w-full min-w-[540px] h-auto select-none rounded-lg"
          role="img"
          aria-label={scene.title}
        >
          <defs>
            <linearGradient id={`bg-grad-${safeBase}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={scene.background || '#0E1422'} />
              <stop offset="100%" stopColor="#162038" />
            </linearGradient>
            <pattern id={`grid-${safeBase}`} width="32" height="32" patternUnits="userSpaceOnUse">
              <path
                d="M 32 0 L 0 0 0 32"
                fill="none"
                stroke="#FFFFFF"
                strokeOpacity="0.035"
                strokeWidth="1"
              />
            </pattern>
            <marker
              id={`arrow-${safeBase}`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill={scene.accentColor || '#38BDF8'} />
            </marker>
          </defs>

          <rect width={800} height={480} rx={14} fill={`url(#bg-grad-${safeBase})`} />
          <rect width={800} height={480} rx={14} fill={`url(#grid-${safeBase})`} />

          {/* Header Bar inside Artwork */}
          <text
            x={26}
            y={32}
            fontSize={15}
            fontWeight={700}
            fill="#F1F5F9"
            fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
          >
            {clampLabel(scene.title, 64)}
          </text>
          {scene.caption && (
            <text
              x={26}
              y={50}
              fontSize={11}
              fill="#94A3B8"
              fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
            >
              {clampLabel(scene.caption, 88)}
            </text>
          )}

          {scene.elements.map((el, idx) => {
            const clickable = el.sourceLines.length > 0 && Boolean(onJumpToLines);
            const handleClick = () => {
              if (clickable && onJumpToLines) {
                onJumpToLines(el.sourceLines);
              }
            };
            const fill = el.fill || '#172138';
            const stroke = el.stroke || scene.accentColor || '#38BDF8';
            const strokeWidth = el.strokeWidth ?? 1.5;
            const opacity = el.opacity ?? 1;
            const textColor = el.textColor || '#F1F5F9';

            if (el.kind === 'line') {
              return (
                <line
                  key={idx}
                  x1={el.x}
                  y1={el.y}
                  x2={el.x2 ?? el.x + 120}
                  y2={el.y2 ?? el.y}
                  stroke={stroke}
                  strokeWidth={Math.max(1.5, strokeWidth)}
                  strokeOpacity={opacity}
                  markerEnd={`url(#arrow-${safeBase})`}
                />
              );
            }

            if (el.kind === 'circle') {
              const r = el.r ?? Math.max(14, Math.min(el.w, el.h) / 2);
              return (
                <g
                  key={idx}
                  onClick={handleClick}
                  style={{ cursor: clickable ? 'pointer' : 'default' }}
                  opacity={opacity}
                >
                  <circle
                    cx={el.x}
                    cy={el.y}
                    r={r}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                  />
                  {el.label && (
                    <text
                      x={el.x}
                      y={el.y + 4}
                      textAnchor="middle"
                      fontSize={11.5}
                      fontWeight={700}
                      fill={textColor}
                      fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                    >
                      {clampLabel(el.label, 18)}
                    </text>
                  )}
                </g>
              );
            }

            if (el.kind === 'ellipse') {
              return (
                <g
                  key={idx}
                  onClick={handleClick}
                  style={{ cursor: clickable ? 'pointer' : 'default' }}
                  opacity={opacity}
                >
                  <ellipse
                    cx={el.x}
                    cy={el.y}
                    rx={Math.max(18, el.w / 2)}
                    ry={Math.max(14, el.h / 2)}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                  />
                  {el.label && (
                    <text
                      x={el.x}
                      y={el.y + 4}
                      textAnchor="middle"
                      fontSize={11.5}
                      fontWeight={600}
                      fill={textColor}
                      fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                    >
                      {clampLabel(el.label, 22)}
                    </text>
                  )}
                </g>
              );
            }

            if (el.kind === 'polygon' && el.points) {
              return (
                <polygon
                  key={idx}
                  points={el.points}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  opacity={opacity}
                />
              );
            }

            if (el.kind === 'badge') {
              const bw = Math.max(88, el.w || 120);
              const bh = Math.max(26, Math.min(40, el.h || 28));
              return (
                <g
                  key={idx}
                  onClick={handleClick}
                  style={{ cursor: clickable ? 'pointer' : 'default' }}
                  opacity={opacity}
                >
                  <rect
                    x={el.x}
                    y={el.y}
                    width={bw}
                    height={bh}
                    rx={bh / 2}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                  />
                  {el.label && (
                    <text
                      x={el.x + bw / 2}
                      y={el.y + bh / 2 + 4}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={700}
                      fill={textColor}
                      fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                    >
                      {clampLabel(el.label, 22)}
                    </text>
                  )}
                </g>
              );
            }

            if (el.kind === 'card') {
              const cw = Math.max(120, el.w || 180);
              const ch = Math.max(54, el.h || 72);
              const lRef =
                el.sourceLines.length > 0
                  ? el.sourceLines.map((n) => `L${n}`).join(',')
                  : '';
              return (
                <g
                  key={idx}
                  onClick={handleClick}
                  style={{ cursor: clickable ? 'pointer' : 'default' }}
                  opacity={opacity}
                >
                  <rect
                    x={el.x}
                    y={el.y}
                    width={cw}
                    height={ch}
                    rx={el.rx ?? 12}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                  />
                  {el.label && (
                    <text
                      x={el.x + 12}
                      y={el.y + 24}
                      fontSize={12.5}
                      fontWeight={700}
                      fill={textColor}
                      fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                    >
                      {clampLabel(el.label, Math.max(16, Math.floor(cw / 7.5)))}
                    </text>
                  )}
                  {el.sublabel && (
                    <text
                      x={el.x + 12}
                      y={el.y + 42}
                      fontSize={10.5}
                      fill="#CBD5E1"
                      fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                    >
                      {clampLabel(el.sublabel, Math.max(18, Math.floor(cw / 6.5)))}
                    </text>
                  )}
                  {lRef && (
                    <text
                      x={el.x + 12}
                      y={el.y + ch - 10}
                      fontSize={10}
                      fontWeight={700}
                      fill="#38BDF8"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {clampLabel(lRef, 18)}
                    </text>
                  )}
                </g>
              );
            }

            // Default rect
            return (
              <g
                key={idx}
                onClick={handleClick}
                style={{ cursor: clickable ? 'pointer' : 'default' }}
                opacity={opacity}
              >
                <rect
                  x={el.x}
                  y={el.y}
                  width={Math.max(16, el.w || 120)}
                  height={Math.max(16, el.h || 60)}
                  rx={el.rx ?? 10}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                />
                {el.label && (
                  <text
                    x={el.x + (el.w || 120) / 2}
                    y={el.y + (el.h || 60) / 2 + 4}
                    textAnchor="middle"
                    fontSize={11.5}
                    fontWeight={600}
                    fill={textColor}
                    fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                  >
                    {clampLabel(el.label, 24)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
