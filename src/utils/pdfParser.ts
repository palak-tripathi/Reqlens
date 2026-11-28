import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { AgentChatSession, AgentDocument, NumberedLine } from '../types/reqlens';
import { sanitizePlainText } from './sanitize';
import { normalizeTranscriptLines } from './transcript';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const MAX_DOCUMENT_LINES = 1200;

export interface ParsedAgentDocumentResult {
  title: string;
  kind: 'pdf' | 'summary' | 'json';
  fileName: string;
  lines: NumberedLine[];
  extractedItemsSummary?: string[];
  truncated: boolean;
}

interface PdfTextItemLike {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
}

export async function extractLinesFromPdfFile(file: File): Promise<{
  lines: NumberedLine[];
  pageCount: number;
  truncated: boolean;
}> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const rawLines: string[] = [];

  try {
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      let currentLine = '';
      let lastY: number | null = null;

      for (const rawItem of textContent.items) {
        const item = rawItem as PdfTextItemLike;
        const text = typeof item.str === 'string' ? item.str : '';
        const y = Array.isArray(item.transform) ? item.transform[5] : null;

        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4 && currentLine.trim()) {
          rawLines.push(currentLine.trim());
          currentLine = '';
        }

        if (text) {
          currentLine = currentLine ? `${currentLine} ${text}` : text;
        }

        if (item.hasEOL && currentLine.trim()) {
          rawLines.push(currentLine.trim());
          currentLine = '';
        }
        if (y !== null) {
          lastY = y;
        }
      }

      if (currentLine.trim()) {
        rawLines.push(currentLine.trim());
      }
    }
  } finally {
    await loadingTask.destroy();
  }

  const normalized = normalizeTranscriptLines(rawLines.join('\n'));
  const truncated = normalized.length > MAX_DOCUMENT_LINES;
  return {
    lines: normalized.slice(0, MAX_DOCUMENT_LINES),
    pageCount: pdf.numPages,
    truncated,
  };
}

export async function parseUploadedAgentFile(file: File): Promise<ParsedAgentDocumentResult> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('File exceeds the 12 MB browser upload limit.');
  }

  const lowerName = file.name.toLowerCase();
  const baseTitle = sanitizePlainText(file.name.replace(/\.[^/.]+$/, ''), 160) || 'Uploaded Document';

  if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
    const { lines, truncated } = await extractLinesFromPdfFile(file);
    if (lines.length === 0) {
      throw new Error(
        'No selectable text was found in this PDF. Export a text-based PDF or paste the text directly.',
      );
    }
    return {
      title: baseTitle,
      kind: 'pdf',
      fileName: file.name,
      lines,
      truncated,
    };
  }

  const rawText = await file.text();
  if (lowerName.endsWith('.json') || file.type === 'application/json') {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      throw new Error('Uploaded JSON file could not be parsed.');
    }

    const linesInput: NumberedLine[] = [];
    if (Array.isArray(parsed.lines)) {
      for (const entry of parsed.lines) {
        if (
          entry &&
          typeof entry === 'object' &&
          typeof (entry as { text?: unknown }).text === 'string'
        ) {
          const text = sanitizePlainText((entry as { text: string }).text, 1400);
          if (text) {
            linesInput.push({
              lineNumber: linesInput.length + 1,
              text,
            });
          }
        }
      }
    }

    const itemsSummary: string[] = [];
    if (Array.isArray(parsed.items)) {
      for (const item of parsed.items) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as {
          displayCode?: string;
          itemType?: string;
          reviewStatus?: string;
          sourceLines?: number[];
          itemData?: Record<string, unknown>;
        };
        const refs =
          Array.isArray(rec.sourceLines) && rec.sourceLines.length > 0
            ? rec.sourceLines.map((n) => `L${n}`).join(',')
            : 'unverified';
        itemsSummary.push(
          `${rec.displayCode || 'ITEM'} [${rec.itemType || 'item'} | ${rec.reviewStatus || 'pending'} | ${refs}]: ${JSON.stringify(rec.itemData || {})}`,
        );
      }
    }

    if (linesInput.length === 0) {
      const prettyLines = normalizeTranscriptLines(JSON.stringify(parsed, null, 2));
      return {
        title:
          typeof (parsed.transcript as { title?: string } | undefined)?.title === 'string'
            ? sanitizePlainText((parsed.transcript as { title: string }).title, 160)
            : baseTitle,
        kind: 'json',
        fileName: file.name,
        lines: prettyLines.slice(0, MAX_DOCUMENT_LINES),
        extractedItemsSummary: itemsSummary.length > 0 ? itemsSummary : undefined,
        truncated: prettyLines.length > MAX_DOCUMENT_LINES,
      };
    }

    return {
      title:
        typeof (parsed.transcript as { title?: string } | undefined)?.title === 'string'
          ? sanitizePlainText((parsed.transcript as { title: string }).title, 160)
          : baseTitle,
      kind: 'json',
      fileName: file.name,
      lines: linesInput.slice(0, MAX_DOCUMENT_LINES),
      extractedItemsSummary: itemsSummary.length > 0 ? itemsSummary : undefined,
      truncated: linesInput.length > MAX_DOCUMENT_LINES,
    };
  }

  const textLines = normalizeTranscriptLines(rawText);
  if (textLines.length === 0) {
    throw new Error('Uploaded file does not contain readable text lines.');
  }

  return {
    title: baseTitle,
    kind: 'summary',
    fileName: file.name,
    lines: textLines.slice(0, MAX_DOCUMENT_LINES),
    truncated: textLines.length > MAX_DOCUMENT_LINES,
  };
}

export function buildAgentSessionMarkdown(
  doc: AgentDocument,
  session: AgentChatSession | null,
): string {
  const parts: string[] = [
    `# ReqLens Ask AI Agent Brief`,
    ``,
    `- **Active Source**: ${doc.title} (${doc.kind.toUpperCase()} · ${doc.lineCount} lines)`,
    `- **Generated**: ${new Date().toISOString()}`,
    ``,
  ];

  if (session && session.messages.length > 0) {
    parts.push(`## Verified Conversation & Proof Citations`, ``);
    for (const msg of session.messages) {
      parts.push(`### ${msg.role === 'user' ? 'Question' : 'Agent Answer'}`);
      parts.push(msg.text, ``);
      if (msg.citations.length > 0) {
        parts.push(`**Proof Citations:**`);
        for (const c of msg.citations) {
          parts.push(
            `- L${c.line} (${c.verified ? 'Verified Quote' : 'Unverified'}): "${c.quote}"`,
          );
        }
        parts.push(``);
      }
      if (msg.gapsFlagged.length > 0) {
        parts.push(`**Gaps Flagged:**`);
        for (const g of msg.gapsFlagged) {
          parts.push(`- ${g.code}: ${g.detail}`);
        }
        parts.push(``);
      }
      if (msg.openQuestionsFlagged.length > 0) {
        parts.push(`**Open Questions:**`);
        for (const oq of msg.openQuestionsFlagged) {
          parts.push(`- ${oq.code}: ${oq.detail}`);
        }
        parts.push(``);
      }
      if (msg.mindmap) {
        parts.push(`**Visual Mindmap (${msg.mindmap.title}):**`, ``, '```mermaid', msg.mindmap.mermaid, '```', ``);
      }
    }
  } else {
    parts.push(`## Numbered Source Lines`, ``);
    for (const line of doc.lines) {
      parts.push(`L${line.lineNumber}: ${line.text}`);
    }
  }

  return parts.join('\n');
}

export function triggerTextDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
