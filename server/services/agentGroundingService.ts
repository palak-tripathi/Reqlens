import type { AgentLlmOutput } from '../schemas/apiSchemas.ts';
import type { NumberedLine } from '../utils/textProcessing.ts';

export interface VerifiedAgentCitation {
  line: number;
  quote: string;
  sourceLineText?: string;
  verified: boolean;
}

export interface VerifiedAgentMindmap {
  title: string;
  nodes: Array<{
    id: string;
    label: string;
    category:
      | 'root'
      | 'requirement'
      | 'conflict'
      | 'gap'
      | 'open_question'
      | 'stakeholder'
      | 'topic';
    sourceLines: number[];
  }>;
  edges: Array<{
    from: string;
    to: string;
    label?: string;
  }>;
  mermaid: string;
}

export interface VerifiedAgentVisualChart {
  title: string;
  chartType: 'bar' | 'breakdown' | 'comparison';
  items: Array<{
    label: string;
    value: number;
    unit?: string;
    category?: string;
    detail?: string;
    sourceLines: number[];
  }>;
}

export interface VerifiedAgentVisualSceneElement {
  kind: 'rect' | 'circle' | 'ellipse' | 'line' | 'polygon' | 'card' | 'badge';
  x: number;
  y: number;
  w: number;
  h: number;
  x2?: number;
  y2?: number;
  r?: number;
  rx?: number;
  points?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  label?: string;
  sublabel?: string;
  textColor?: string;
  sourceLines: number[];
}

export interface VerifiedAgentVisualScene {
  title: string;
  caption?: string;
  background: string;
  accentColor: string;
  elements: VerifiedAgentVisualSceneElement[];
}

export interface VerifiedAgentResponse {
  model: string;
  answer: string;
  citations: VerifiedAgentCitation[];
  gapsFlagged: Array<{ code: string; detail: string }>;
  openQuestionsFlagged: Array<{ code: string; detail: string }>;
  mindmap?: VerifiedAgentMindmap;
  visualChart?: VerifiedAgentVisualChart;
  visualScene?: VerifiedAgentVisualScene;
}

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

function clampNum(val: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function sanitizeHexColor(raw: string | undefined, fallback: string): string {
  return raw && HEX_COLOR_RE.test(raw) ? raw : fallback;
}

function sanitizePolygonPoints(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const pairs = raw
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [px, py] = pair.split(',').map((n) => Number(n));
      if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
      return `${Math.max(0, Math.min(800, Math.round(px)))},${Math.max(0, Math.min(480, Math.round(py)))}`;
    })
    .filter((p): p is string => p !== null);
  return pairs.length >= 3 ? pairs.slice(0, 12).join(' ') : undefined;
}

function normalizeForQuoteMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function quoteMatchesLine(quote: string, lineText: string): boolean {
  const normQuote = normalizeForQuoteMatch(quote);
  const normLine = normalizeForQuoteMatch(lineText);
  if (!normQuote || !normLine) return false;
  if (normLine.includes(normQuote)) return true;

  // Allow partial substring containment when quote is a trimmed excerpt
  const quoteWords = normQuote.split(' ').filter((w) => w.length >= 3);
  if (quoteWords.length >= 3) {
    let matches = 0;
    for (const w of quoteWords) {
      if (normLine.includes(w)) matches += 1;
    }
    return matches / quoteWords.length >= 0.75;
  }
  return false;
}

function sanitizeMermaidId(raw: string, fallbackIndex: number): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '');
  return cleaned || `node_${fallbackIndex}`;
}

function escapeMermaidText(raw: string): string {
  return raw
    .replace(/[\r\n]+/g, ' ')
    .replace(/["`[\](){}<>]/g, "'")
    .trim()
    .slice(0, 90);
}

export function buildSafeMermaidMindmap(
  nodes: VerifiedAgentMindmap['nodes'],
  edges: VerifiedAgentMindmap['edges'],
): string {
  const lines: string[] = ['flowchart LR'];
  for (const node of nodes) {
    const lRefs =
      node.sourceLines.length > 0 ? ` (${node.sourceLines.map((n) => `L${n}`).join(', ')})` : '';
    const safeLabel = escapeMermaidText(`${node.label}${lRefs}`);
    lines.push(`  ${node.id}["${safeLabel}"]`);
  }
  for (const edge of edges) {
    const safeEdgeLabel = edge.label ? escapeMermaidText(edge.label) : '';
    if (safeEdgeLabel) {
      lines.push(`  ${edge.from} -->|${safeEdgeLabel}| ${edge.to}`);
    } else {
      lines.push(`  ${edge.from} --> ${edge.to}`);
    }
  }
  return lines.join('\n');
}

export function verifyAgentResponseProof(
  model: string,
  rawOutput: AgentLlmOutput,
  sourceLines: NumberedLine[],
): VerifiedAgentResponse {
  const lineMap = new Map<number, string>();
  for (const line of sourceLines) {
    lineMap.set(line.lineNumber, line.text);
  }

  const seenLines = new Set<number>();
  const citations: VerifiedAgentCitation[] = [];

  for (const citation of rawOutput.citations) {
    if (seenLines.has(citation.line)) continue;
    const actualText = lineMap.get(citation.line);
    if (actualText === undefined) {
      citations.push({
        line: citation.line,
        quote: citation.quote,
        verified: false,
      });
      seenLines.add(citation.line);
      continue;
    }

    const verified = quoteMatchesLine(citation.quote, actualText);
    citations.push({
      line: citation.line,
      quote: citation.quote,
      sourceLineText: actualText,
      verified,
    });
    seenLines.add(citation.line);
  }

  let verifiedMindmap: VerifiedAgentMindmap | undefined;
  if (rawOutput.mindmap && rawOutput.mindmap.nodes.length > 0) {
    const idMap = new Map<string, string>();
    const safeNodes: VerifiedAgentMindmap['nodes'] = [];

    rawOutput.mindmap.nodes.forEach((node, idx) => {
      const safeId = sanitizeMermaidId(node.id, idx + 1);
      if (!idMap.has(node.id)) {
        idMap.set(node.id, safeId);
      }
      const validLines = Array.from(
        new Set(node.sourceLines.filter((n) => lineMap.has(n))),
      ).sort((a, b) => a - b);

      safeNodes.push({
        id: idMap.get(node.id)!,
        label: node.label,
        category: node.category,
        sourceLines: validLines,
      });
    });

    const validIds = new Set(safeNodes.map((n) => n.id));
    const safeEdges: VerifiedAgentMindmap['edges'] = [];
    for (const edge of rawOutput.mindmap.edges) {
      const from = idMap.get(edge.from);
      const to = idMap.get(edge.to);
      if (from && to && from !== to && validIds.has(from) && validIds.has(to)) {
        safeEdges.push({
          from,
          to,
          label: edge.label || undefined,
        });
      }
    }

    verifiedMindmap = {
      title: rawOutput.mindmap.title,
      nodes: safeNodes,
      edges: safeEdges,
      mermaid: buildSafeMermaidMindmap(safeNodes, safeEdges),
    };
  }

  let verifiedChart: VerifiedAgentVisualChart | undefined;
  if (rawOutput.visualChart && rawOutput.visualChart.items.length > 0) {
    verifiedChart = {
      title: rawOutput.visualChart.title,
      chartType: rawOutput.visualChart.chartType,
      items: rawOutput.visualChart.items.map((item) => ({
        label: item.label,
        value: item.value,
        unit: item.unit || undefined,
        category: item.category || undefined,
        detail: item.detail || undefined,
        sourceLines: Array.from(
          new Set(item.sourceLines.filter((n) => lineMap.has(n))),
        ).sort((a, b) => a - b),
      })),
    };
  }

  let verifiedScene: VerifiedAgentVisualScene | undefined;
  if (rawOutput.visualScene && rawOutput.visualScene.elements.length > 0) {
    verifiedScene = {
      title: rawOutput.visualScene.title,
      caption: rawOutput.visualScene.caption || undefined,
      background: sanitizeHexColor(rawOutput.visualScene.background, '#0E1422'),
      accentColor: sanitizeHexColor(rawOutput.visualScene.accentColor, '#6366F1'),
      elements: rawOutput.visualScene.elements.slice(0, 48).map((el) => ({
        kind: el.kind,
        x: clampNum(el.x, -40, 820, 40),
        y: clampNum(el.y, -40, 500, 40),
        w: clampNum(el.w, 0, 820, 140),
        h: clampNum(el.h, 0, 500, 64),
        x2: el.x2 !== undefined ? clampNum(el.x2, -40, 820, 200) : undefined,
        y2: el.y2 !== undefined ? clampNum(el.y2, -40, 500, 200) : undefined,
        r: el.r !== undefined ? clampNum(el.r, 1, 380, 24) : undefined,
        rx: el.rx !== undefined ? clampNum(el.rx, 0, 200, 12) : undefined,
        points: sanitizePolygonPoints(el.points),
        fill: el.fill ? sanitizeHexColor(el.fill, '#172138') : undefined,
        stroke: el.stroke ? sanitizeHexColor(el.stroke, '#38BDF8') : undefined,
        strokeWidth:
          el.strokeWidth !== undefined
            ? Math.max(0, Math.min(16, el.strokeWidth))
            : undefined,
        opacity:
          el.opacity !== undefined ? Math.max(0.05, Math.min(1, el.opacity)) : undefined,
        label: el.label || undefined,
        sublabel: el.sublabel || undefined,
        textColor: el.textColor ? sanitizeHexColor(el.textColor, '#F1F5F9') : undefined,
        sourceLines: Array.from(
          new Set((el.sourceLines || []).filter((n) => lineMap.has(n))),
        ).sort((a, b) => a - b),
      })),
    };
  }

  return {
    model,
    answer: rawOutput.answer,
    citations,
    gapsFlagged: rawOutput.gapsFlagged,
    openQuestionsFlagged: rawOutput.openQuestionsFlagged,
    mindmap: verifiedMindmap,
    visualChart: verifiedChart,
    visualScene: verifiedScene,
  };
}
