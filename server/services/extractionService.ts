import {
  ConflictError,
  NotFoundError,
} from '../middleware/errorHandler.ts';
import {
  replaceTranscriptItemsTransactionally,
  type ExtractedItemRecord,
  type NewExtractedItemInput,
} from '../repositories/itemRepository.ts';
import {
  acquireProcessingLock,
  findTranscriptByIdForUser,
  setTranscriptStatus,
  type TranscriptRecord,
} from '../repositories/transcriptRepository.ts';
import {
  splitTranscriptLines,
  validateSourceLines,
} from '../utils/textProcessing.ts';
import { extractRequirementsWithLlm } from './llmService.ts';

function normalizeKey(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function deriveShortTitle(description: string): string {
  const cleaned = description.replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ').slice(0, 7);
  return words.join(' ').replace(/[.,;:]+$/, '');
}

function remapCode(rawCode: string, codeMap: Map<string, string>): string {
  const key = rawCode.trim().toUpperCase();
  return codeMap.get(key) ?? rawCode.trim();
}

function remapCodes(rawCodes: string[] | undefined, codeMap: Map<string, string>): string[] {
  if (!Array.isArray(rawCodes)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawCodes) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const mapped = remapCode(trimmed, codeMap);
    if (!seen.has(mapped)) {
      seen.add(mapped);
      out.push(mapped);
    }
  }
  return out;
}

function isStakeholderSupportedInTranscript(nameOrRole: string, originalText: string): boolean {
  const lowerTranscript = originalText.toLowerCase();
  const full = nameOrRole.toLowerCase().trim();
  if (!full) return false;
  if (lowerTranscript.includes(full)) return true;

  // Check primary name/role before parentheses, e.g. "Maya (Product Manager)" -> "maya" or "product manager"
  const baseName = full.replace(/\([^)]*\)/g, '').trim();
  if (baseName.length >= 2 && lowerTranscript.includes(baseName)) return true;

  const parenMatches = full.match(/\(([^)]+)\)/);
  if (parenMatches?.[1] && parenMatches[1].trim().length >= 3) {
    if (lowerTranscript.includes(parenMatches[1].trim())) return true;
  }

  return false;
}

export async function runTranscriptExtraction(
  transcriptId: string,
  userId: string,
): Promise<{ transcript: TranscriptRecord; items: ExtractedItemRecord[] }> {
  const transcript = await findTranscriptByIdForUser(transcriptId, userId);
  if (!transcript) {
    throw new NotFoundError('Transcript not found.');
  }

  const locked = await acquireProcessingLock(transcriptId, userId);
  if (!locked) {
    throw new ConflictError(
      'Extraction is already in progress for this transcript. Please wait for it to finish.',
    );
  }

  try {
    const lines = splitTranscriptLines(transcript.originalText);
    const totalLines = lines.length;
    const rawResult = await extractRequirementsWithLlm(lines);

    const validatedItems: NewExtractedItemInput[] = [];
    const codeMap = new Map<string, string>();
    let sortOrder = 0;
    let frCounter = 0;
    let nfrCounter = 0;
    let compCounter = 0;

    const seenReqDescs = new Set<string>();
    for (const reqItem of rawResult.requirements) {
      const descKey = normalizeKey(reqItem.description);
      if (seenReqDescs.has(descKey)) continue;
      seenReqDescs.add(descKey);

      const validLines = validateSourceLines(reqItem.sourceLines, totalLines);
      const code =
        reqItem.category === 'functional'
          ? `FR-${String(++frCounter).padStart(2, '0')}`
          : reqItem.category === 'compliance'
            ? `COMP-${String(++compCounter).padStart(2, '0')}`
            : `NFR-${String(++nfrCounter).padStart(2, '0')}`;

      codeMap.set(reqItem.code.trim().toUpperCase(), code);

      validatedItems.push({
        itemType: 'requirement',
        displayCode: code,
        itemData: {
          category: reqItem.category,
          title: reqItem.title?.trim() || deriveShortTitle(reqItem.description),
          description: reqItem.description,
          priority: reqItem.priority,
          stakeholder: reqItem.stakeholder?.trim() || 'Unspecified',
        },
        sourceLines: validLines,
        reviewStatus: validLines.length > 0 ? 'pending' : 'unverified',
        sortOrder: sortOrder++,
      });
    }

    let confCounter = 0;
    const seenConflicts = new Set<string>();
    for (const conflictItem of rawResult.conflicts ?? []) {
      const validALines = validateSourceLines(conflictItem.statementALines, totalLines);
      const validBLines = validateSourceLines(conflictItem.statementBLines, totalLines);
      const validLines = validateSourceLines(
        [...validALines, ...validBLines, ...(conflictItem.sourceLines ?? [])],
        totalLines,
      );
      const sig = `${normalizeKey(conflictItem.title)}|${validALines.join(',')}|${validBLines.join(',')}`;
      if (seenConflicts.has(sig)) continue;
      seenConflicts.add(sig);

      const code = `CONF-${String(++confCounter).padStart(2, '0')}`;
      codeMap.set(conflictItem.code.trim().toUpperCase(), code);

      const hasBothSidesTraceable = validALines.length > 0 && validBLines.length > 0 && validLines.length > 0;

      validatedItems.push({
        itemType: 'conflict',
        displayCode: code,
        itemData: {
          conflictType: conflictItem.conflictType,
          title: conflictItem.title,
          statementA: conflictItem.statementA,
          statementALines: validALines,
          stakeholderA: conflictItem.stakeholderA,
          statementB: conflictItem.statementB,
          statementBLines: validBLines,
          stakeholderB: conflictItem.stakeholderB,
          explanation: conflictItem.explanation,
          clarificationQuestion: conflictItem.clarificationQuestion,
          resolutionStatus: 'unresolved',
        },
        sourceLines: validLines,
        reviewStatus: hasBothSidesTraceable ? 'pending' : 'unverified',
        sortOrder: sortOrder++,
      });
    }

    let gapCounter = 0;
    const seenGaps = new Set<string>();
    for (const gapItem of rawResult.gaps ?? []) {
      const titleKey = normalizeKey(gapItem.title);
      if (seenGaps.has(titleKey)) continue;
      seenGaps.add(titleKey);

      const validLines = validateSourceLines(gapItem.sourceLines ?? [], totalLines);
      const code = `GAP-${String(++gapCounter).padStart(2, '0')}`;
      codeMap.set(gapItem.code.trim().toUpperCase(), code);

      validatedItems.push({
        itemType: 'gap',
        displayCode: code,
        itemData: {
          area: gapItem.area,
          gapType: gapItem.gapType,
          title: gapItem.title,
          description: gapItem.description,
          impact: gapItem.impact,
          suggestion: gapItem.suggestion,
        },
        sourceLines: validLines,
        reviewStatus: validLines.length > 0 ? 'pending' : 'unverified',
        sortOrder: sortOrder++,
      });
    }

    let usCounter = 0;
    const seenStories = new Set<string>();
    for (const storyItem of rawResult.userStories) {
      const storyKey = normalizeKey(storyItem.story);
      if (seenStories.has(storyKey)) continue;
      seenStories.add(storyKey);

      const validLines = validateSourceLines(storyItem.sourceLines, totalLines);
      const code = `US-${String(++usCounter).padStart(2, '0')}`;
      codeMap.set(storyItem.code.trim().toUpperCase(), code);

      validatedItems.push({
        itemType: 'user_story',
        displayCode: code,
        itemData: {
          story: storyItem.story,
          acceptanceCriteria: storyItem.acceptanceCriteria,
          relatedRequirementCodes: remapCodes(storyItem.relatedRequirementCodes, codeMap),
        },
        sourceLines: validLines,
        reviewStatus: validLines.length > 0 ? 'pending' : 'unverified',
        sortOrder: sortOrder++,
      });
    }

    let oqCounter = 0;
    const seenQuestions = new Set<string>();
    for (const qItem of rawResult.openQuestions) {
      const qKey = normalizeKey(qItem.question);
      if (seenQuestions.has(qKey)) continue;
      seenQuestions.add(qKey);

      const validLines = validateSourceLines(qItem.sourceLines, totalLines);
      const code = `OQ-${String(++oqCounter).padStart(2, '0')}`;
      codeMap.set(qItem.code.trim().toUpperCase(), code);

      validatedItems.push({
        itemType: 'open_question',
        displayCode: code,
        itemData: {
          question: qItem.question,
          ambiguityReason: qItem.ambiguityReason,
          relatedCode: qItem.relatedCode ? remapCode(qItem.relatedCode, codeMap) : '',
        },
        sourceLines: validLines,
        reviewStatus: validLines.length > 0 ? 'pending' : 'unverified',
        sortOrder: sortOrder++,
      });
    }

    let shCounter = 0;
    const seenStakeholders = new Set<string>();
    for (const shItem of rawResult.stakeholders) {
      const shKey = normalizeKey(shItem.nameOrRole);
      if (seenStakeholders.has(shKey)) continue;
      seenStakeholders.add(shKey);

      const validLines = validateSourceLines(shItem.sourceLines, totalLines);
      const supportedInTranscript = isStakeholderSupportedInTranscript(
        shItem.nameOrRole,
        transcript.originalText,
      );
      const code = `SH-${String(++shCounter).padStart(2, '0')}`;
      codeMap.set(shItem.code.trim().toUpperCase(), code);

      validatedItems.push({
        itemType: 'stakeholder',
        displayCode: code,
        itemData: {
          nameOrRole: shItem.nameOrRole,
          statements: shItem.statements ?? [],
          relatedRequirements: remapCodes(shItem.relatedRequirements, codeMap),
          conflicts: remapCodes(shItem.conflicts, codeMap),
          interest: shItem.interest,
          influence: shItem.influence,
        },
        sourceLines: validLines,
        reviewStatus: validLines.length > 0 && supportedInTranscript ? 'pending' : 'unverified',
        sortOrder: sortOrder++,
      });
    }

    const persistedItems = await replaceTranscriptItemsTransactionally(
      transcriptId,
      transcript.projectId,
      userId,
      validatedItems,
    );

    const updatedTranscript = (await findTranscriptByIdForUser(transcriptId, userId))!;
    return { transcript: updatedTranscript, items: persistedItems };
  } catch (err) {
    const safeMessage =
      err instanceof Error ? err.message.slice(0, 400) : 'Extraction failed unexpectedly.';
    await setTranscriptStatus(transcriptId, userId, 'failed', safeMessage);
    throw err;
  }
}
