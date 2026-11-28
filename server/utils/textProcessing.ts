import { config } from '../config.ts';

export interface NumberedLine {
  lineNumber: number;
  text: string;
}

export function normalizeTranscriptText(rawText: string): string {
  return rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

export function splitTranscriptLines(normalizedText: string): NumberedLine[] {
  const lines = normalizedText.split('\n');
  return lines.map((text, idx) => ({
    lineNumber: idx + 1,
    text,
  }));
}

export function formatNumberedTranscriptForPrompt(lines: NumberedLine[]): string {
  return lines.map((line) => `L${line.lineNumber}: ${line.text}`).join('\n');
}

export function validateTranscriptBounds(normalizedText: string): {
  valid: boolean;
  reason?: string;
  lineCount: number;
} {
  if (!normalizedText || normalizedText.length < 20) {
    return {
      valid: false,
      reason: 'Transcript text must be at least 20 characters long.',
      lineCount: 0,
    };
  }

  if (normalizedText.length > config.maxTranscriptChars) {
    return {
      valid: false,
      reason: `Transcript exceeds maximum allowed length of ${config.maxTranscriptChars.toLocaleString()} characters.`,
      lineCount: 0,
    };
  }

  const lines = normalizedText.split('\n');
  if (lines.length > config.maxTranscriptLines) {
    return {
      valid: false,
      reason: `Transcript exceeds maximum allowed line count of ${config.maxTranscriptLines} lines.`,
      lineCount: lines.length,
    };
  }

  return {
    valid: true,
    lineCount: lines.length,
  };
}

export function validateSourceLines(rawLines: number[], totalLines: number): number[] {
  const seen = new Set<number>();
  for (const num of rawLines) {
    if (Number.isInteger(num) && num >= 1 && num <= totalLines) {
      seen.add(num);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}
