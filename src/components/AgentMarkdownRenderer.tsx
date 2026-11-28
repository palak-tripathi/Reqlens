import { Check, Copy } from 'lucide-react';
import { Fragment, type ReactNode, useState } from 'react';

interface AgentMarkdownRendererProps {
  content: string;
  onJumpToLine?: (lineNumber: number) => void;
}

function renderInlineTokens(
  text: string,
  onJumpToLine?: (lineNumber: number) => void,
): ReactNode[] {
  // Tokenize **bold**, *italic*, `code`, and L-references like [L1] or L12
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[?L(\d{1,4})\]?)/g;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const lineNumStr = match[2];

    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`b-${keyCounter++}`} className="font-semibold text-[#0F172A] dark:text-[#FFFFFF]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={`i-${keyCounter++}`} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`c-${keyCounter++}`}
          className="rounded bg-[#EBF0F7] dark:bg-[#1B2640] px-1.5 py-0.5 font-mono text-[12px] text-[#4F46E5] dark:text-[#A5B4FC]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (lineNumStr) {
      const lineNum = Number.parseInt(lineNumStr, 10);
      if (onJumpToLine && Number.isFinite(lineNum) && lineNum > 0) {
        parts.push(
          <button
            key={`l-${keyCounter++}`}
            type="button"
            onClick={() => onJumpToLine(lineNum)}
            className="inline-flex items-center rounded bg-[#E0F2FE] dark:bg-[#38BDF8]/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:underline cursor-pointer mx-0.5"
          >
            L{lineNum}
          </button>,
        );
      } else {
        parts.push(
          <span
            key={`l-${keyCounter++}`}
            className="font-mono text-[12px] font-semibold text-[#0284C7] dark:text-[#38BDF8]"
          >
            {token}
          </span>,
        );
      }
    } else {
      parts.push(token);
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[#0E1422] text-[#E0E7FF]">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px] text-[#94A3B8]">
        <span className="font-mono lowercase">{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
        >
          {copied ? <Check className="h-3 w-3 text-[#4ADE80]" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

export function AgentMarkdownRenderer({ content, onJumpToLine }: AgentMarkdownRendererProps) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(<CodeBlock key={`code-${i}`} language={lang} code={codeLines.join('\n')} />);
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-2.5 overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#0E1422]"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#172138]">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-3 py-2 font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    {renderInlineTokens(h, onJumpToLine)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="border-b last:border-b-0 border-[var(--border-hairline)] odd:bg-transparent even:bg-[#F4F7FB]/70 dark:even:bg-[#131B2E]/70"
                >
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3 py-2 align-top text-[#334155] dark:text-[#CBD5E1]"
                    >
                      {renderInlineTokens(row[cIdx] ?? '', onJumpToLine)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      blocks.push(
        <p
          key={`h-${i}`}
          className={`font-display font-bold text-[#0F172A] dark:text-[#F1F5F9] ${
            level === 1 ? 'text-base mt-2' : level === 2 ? 'text-sm mt-2' : 'text-xs uppercase tracking-wide mt-1.5 text-[#0284C7] dark:text-[#38BDF8]'
          }`}
        >
          {renderInlineTokens(text, onJumpToLine)}
        </p>,
      );
      i += 1;
      continue;
    }

    // Bullet list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc pl-5 space-y-1 text-sm leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineTokens(item, onJumpToLine)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Numbered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="list-decimal pl-5 space-y-1 text-sm leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineTokens(item, onJumpToLine)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim()) &&
      !(
        lines[i].trim().includes('|') &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      )
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }

    blocks.push(
      <p key={`p-${i}`} className="text-sm leading-relaxed whitespace-pre-wrap">
        {paraLines.map((pLine, pIdx) => (
          <Fragment key={pIdx}>
            {pIdx > 0 && '\n'}
            {renderInlineTokens(pLine, onJumpToLine)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className="space-y-2 text-[#0F172A] dark:text-[#F1F5F9]">{blocks}</div>;
}
