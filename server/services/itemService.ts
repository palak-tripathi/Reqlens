import { NotFoundError, ValidationError } from '../middleware/errorHandler.ts';
import {
  findItemByIdForUser,
  updateItemForUser,
  type ExtractedItemRecord,
} from '../repositories/itemRepository.ts';
import { findTranscriptByIdForUser } from '../repositories/transcriptRepository.ts';
import {
  conflictItemDataSchema,
  gapItemDataSchema,
  openQuestionItemDataSchema,
  requirementItemDataSchema,
  stakeholderItemDataSchema,
  updateItemSchema,
  userStoryItemDataSchema,
} from '../schemas/apiSchemas.ts';
import { validateSourceLines } from '../utils/textProcessing.ts';

export async function getAuthorizedItem(
  itemId: string,
  userId: string,
): Promise<ExtractedItemRecord> {
  const item = await findItemByIdForUser(itemId, userId);
  if (!item) {
    throw new NotFoundError('Extracted item not found.');
  }
  return item;
}

export async function patchAuthorizedItem(
  itemId: string,
  userId: string,
  rawBody: unknown,
): Promise<ExtractedItemRecord> {
  const existing = await findItemByIdForUser(itemId, userId);
  if (!existing) {
    throw new NotFoundError('Extracted item not found.');
  }

  const parsed = updateItemSchema.parse(rawBody);
  const transcript = await findTranscriptByIdForUser(existing.transcriptId, userId);
  if (!transcript) {
    throw new NotFoundError('Parent transcript not found.');
  }

  let validatedItemData: Record<string, unknown> | undefined;
  if (parsed.itemData !== undefined) {
    const merged = { ...existing.itemData, ...parsed.itemData };
    switch (existing.itemType) {
      case 'requirement':
        validatedItemData = requirementItemDataSchema.parse(merged);
        break;
      case 'conflict':
        validatedItemData = conflictItemDataSchema.parse(merged);
        break;
      case 'gap':
        validatedItemData = gapItemDataSchema.parse(merged);
        break;
      case 'user_story':
        validatedItemData = userStoryItemDataSchema.parse(merged);
        break;
      case 'open_question':
        validatedItemData = openQuestionItemDataSchema.parse(merged);
        break;
      case 'stakeholder':
        validatedItemData = stakeholderItemDataSchema.parse(merged);
        break;
    }
  }

  let validatedSourceLines: number[] | undefined;
  if (parsed.sourceLines !== undefined) {
    validatedSourceLines = validateSourceLines(parsed.sourceLines, transcript.lineCount);
    if (validatedSourceLines.length !== parsed.sourceLines.length) {
      throw new ValidationError(
        `Source lines must be valid line numbers between 1 and ${transcript.lineCount}.`,
      );
    }
  }

  const updated = await updateItemForUser(itemId, userId, {
    itemData: validatedItemData,
    sourceLines: validatedSourceLines,
    reviewStatus: parsed.reviewStatus,
  });

  if (!updated) {
    throw new NotFoundError('Extracted item not found.');
  }

  return updated;
}
