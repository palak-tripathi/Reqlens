import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { NotFoundError } from '../middleware/errorHandler.ts';
import { listItemsForTranscript, type ExtractedItemRecord } from '../repositories/itemRepository.ts';
import { findProjectByIdForUser } from '../repositories/projectRepository.ts';
import { findTranscriptByIdForUser } from '../repositories/transcriptRepository.ts';
import { sanitizeDownloadFilename } from '../utils/security.ts';

function formatSourceRefs(lines: number[]): string {
  if (!lines || lines.length === 0) return 'Unverified (No source line)';
  return lines.map((line) => `L${line}`).join(', ');
}

function formatStatusLabel(status: string): string {
  switch (status) {
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'unverified':
      return 'Unverified';
    default:
      return 'Pending Review';
  }
}

function makeTableCell(text: string, bold = false, fillHex?: string): TableCell {
  return new TableCell({
    shading: fillHex
      ? { type: ShadingType.CLEAR, color: 'auto', fill: fillHex }
      : undefined,
    margins: { top: 100, bottom: 100, left: 140, right: 140 },
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text,
            bold,
            size: 20,
            color: '302B35',
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

function buildSectionHeading(title: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 320, after: 140 },
    children: [
      new TextRun({
        text: title,
        bold: true,
        size: 28,
        color: '302B35',
        font: 'Calibri',
      }),
    ],
  });
}

function buildEmptyNotice(message: string): Paragraph {
  return new Paragraph({
    spacing: { after: 180 },
    children: [
      new TextRun({
        text: message,
        italics: true,
        size: 20,
        color: '766C76',
        font: 'Calibri',
      }),
    ],
  });
}

function buildRequirementsTable(items: ExtractedItemRecord[], headerFillHex = 'E9DFF3'): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: [
      makeTableCell('ID', true, headerFillHex),
      makeTableCell('Title & Description', true, headerFillHex),
      makeTableCell('Stakeholder', true, headerFillHex),
      makeTableCell('Priority', true, headerFillHex),
      makeTableCell('Source', true, headerFillHex),
      makeTableCell('Status', true, headerFillHex),
    ],
  });

  const dataRows = items.map((item) => {
    const data = item.itemData as {
      title?: string;
      description?: string;
      stakeholder?: string;
      priority?: string;
    };
    const combinedDesc = data.title
      ? `${data.title}\n${String(data.description || '')}`
      : String(data.description || '');
    return new TableRow({
      children: [
        makeTableCell(item.displayCode, true),
        makeTableCell(combinedDesc),
        makeTableCell(String(data.stakeholder || 'Unspecified')),
        makeTableCell(String(data.priority || 'unspecified').toUpperCase()),
        makeTableCell(formatSourceRefs(item.sourceLines)),
        makeTableCell(formatStatusLabel(item.reviewStatus)),
      ],
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
      left: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
      right: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
    },
    rows: [headerRow, ...dataRows],
  });
}

export async function generateTranscriptDocx(
  transcriptId: string,
  userId: string,
): Promise<{ buffer: Buffer; filename: string }> {
  const transcript = await findTranscriptByIdForUser(transcriptId, userId);
  if (!transcript) {
    throw new NotFoundError('Transcript not found.');
  }

  const project = await findProjectByIdForUser(transcript.projectId, userId);
  if (!project) {
    throw new NotFoundError('Project not found.');
  }

  const items = await listItemsForTranscript(transcriptId, userId);

  const functionalReqs = items.filter(
    (item) =>
      item.itemType === 'requirement' &&
      (item.itemData as { category?: string }).category === 'functional',
  );
  const nonFunctionalReqs = items.filter(
    (item) =>
      item.itemType === 'requirement' &&
      (item.itemData as { category?: string }).category === 'non_functional',
  );
  const complianceReqs = items.filter(
    (item) =>
      item.itemType === 'requirement' &&
      (item.itemData as { category?: string }).category === 'compliance',
  );
  const conflicts = items.filter((item) => item.itemType === 'conflict');
  const gaps = items.filter((item) => item.itemType === 'gap');
  const userStories = items.filter((item) => item.itemType === 'user_story');
  const openQuestions = items.filter((item) => item.itemType === 'open_question');
  const stakeholders = items.filter((item) => item.itemType === 'stakeholder');

  const children: (Paragraph | Table)[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: `${project.name} — Requirements Specification`,
          bold: true,
          size: 38,
          color: '302B35',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: `Transcript: ${transcript.title}`,
          bold: true,
          size: 24,
          color: '4A4252',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 240 },
      children: [
        new TextRun({
          text: `Generated by ReqLens on ${new Date().toISOString().slice(0, 10)} · Source Lines: ${transcript.lineCount} · Total Extracted Items: ${items.length}`,
          size: 20,
          color: '766C76',
          font: 'Calibri',
        }),
      ],
    }),
  ];

  const approvedCount = items.filter((i) => i.reviewStatus === 'approved').length;
  const pendingCount = items.filter((i) => i.reviewStatus === 'pending').length;
  const unverifiedCount = items.filter((i) => i.reviewStatus === 'unverified').length;
  const rejectedCount = items.filter((i) => i.reviewStatus === 'rejected').length;

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
        bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
        left: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
        right: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
        insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
        insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
      },
      rows: [
        new TableRow({
          children: [
            makeTableCell('Approved', true, 'D9E9DF'),
            makeTableCell('Pending Review', true, 'DCE7F2'),
            makeTableCell('Unverified', true, 'F1E8B9'),
            makeTableCell('Rejected', true, 'F4DCD5'),
          ],
        }),
        new TableRow({
          children: [
            makeTableCell(String(approvedCount)),
            makeTableCell(String(pendingCount)),
            makeTableCell(String(unverifiedCount)),
            makeTableCell(String(rejectedCount)),
          ],
        }),
      ],
    }),
  );

  // 1. Detected Conflicts & Contradictions
  children.push(buildSectionHeading('1. Detected Conflicts & Contradictions'));
  if (conflicts.length === 0) {
    children.push(buildEmptyNotice('No conflicts or contradictions detected in this transcript.'));
  } else {
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
        },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              makeTableCell('ID', true, 'F4DCD5'),
              makeTableCell('Conflict & Explanation', true, 'F4DCD5'),
              makeTableCell('Conflicting Positions', true, 'F4DCD5'),
              makeTableCell('Clarification Question', true, 'F4DCD5'),
              makeTableCell('Status', true, 'F4DCD5'),
            ],
          }),
          ...conflicts.map((cItem) => {
            const data = cItem.itemData as {
              title?: string;
              statementA?: string;
              statementALines?: number[];
              stakeholderA?: string;
              statementB?: string;
              statementBLines?: number[];
              stakeholderB?: string;
              explanation?: string;
              clarificationQuestion?: string;
            };
            const posText = [
              `A (${data.stakeholderA || 'Stakeholder'}, ${formatSourceRefs(data.statementALines || [])}): ${data.statementA || ''}`,
              `B (${data.stakeholderB || 'Stakeholder'}, ${formatSourceRefs(data.statementBLines || [])}): ${data.statementB || ''}`,
            ].join('\n\n');
            return new TableRow({
              children: [
                makeTableCell(cItem.displayCode, true),
                makeTableCell(`${data.title || ''}\n${data.explanation || ''}`),
                makeTableCell(posText),
                makeTableCell(String(data.clarificationQuestion || '')),
                makeTableCell(formatStatusLabel(cItem.reviewStatus)),
              ],
            });
          }),
        ],
      }),
    );
  }

  // 2. Functional Requirements
  children.push(buildSectionHeading('2. Functional Requirements'));
  if (functionalReqs.length === 0) {
    children.push(buildEmptyNotice('No functional requirements recorded for this transcript.'));
  } else {
    children.push(buildRequirementsTable(functionalReqs, 'E9DFF3'));
  }

  // 3. Non-Functional Requirements
  children.push(buildSectionHeading('3. Non-Functional Requirements'));
  if (nonFunctionalReqs.length === 0) {
    children.push(buildEmptyNotice('No non-functional requirements recorded for this transcript.'));
  } else {
    children.push(buildRequirementsTable(nonFunctionalReqs, 'DCE7F2'));
  }

  // 4. Compliance & Regulatory Requirements
  children.push(buildSectionHeading('4. Compliance & Regulatory Requirements'));
  if (complianceReqs.length === 0) {
    children.push(buildEmptyNotice('No compliance requirements recorded for this transcript.'));
  } else {
    children.push(buildRequirementsTable(complianceReqs, 'F4DCD5'));
  }

  // 5. Requirement Gap Analysis
  children.push(buildSectionHeading('5. Requirement Gap Analysis'));
  if (gaps.length === 0) {
    children.push(buildEmptyNotice('No requirement gaps or missing specifications identified.'));
  } else {
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
        },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              makeTableCell('ID', true, 'F1E8B9'),
              makeTableCell('Area & Type', true, 'F1E8B9'),
              makeTableCell('Gap & Impact', true, 'F1E8B9'),
              makeTableCell('Recommendation', true, 'F1E8B9'),
              makeTableCell('Source', true, 'F1E8B9'),
            ],
          }),
          ...gaps.map((gItem) => {
            const data = gItem.itemData as {
              area?: string;
              gapType?: string;
              title?: string;
              description?: string;
              impact?: string;
              suggestion?: string;
            };
            const typeLabel =
              data.gapType === 'inferred_suggestion' ? 'Inferred Suggestion' : 'Explicitly Missing';
            return new TableRow({
              children: [
                makeTableCell(gItem.displayCode, true),
                makeTableCell(`${data.area || ''}\n(${typeLabel})`),
                makeTableCell(`${data.title || ''}: ${data.description || ''}\nImpact: ${data.impact || ''}`),
                makeTableCell(String(data.suggestion || '')),
                makeTableCell(formatSourceRefs(gItem.sourceLines)),
              ],
            });
          }),
        ],
      }),
    );
  }

  // 6. User Stories & Acceptance Criteria
  children.push(buildSectionHeading('6. User Stories & Acceptance Criteria'));
  if (userStories.length === 0) {
    children.push(buildEmptyNotice('No user stories recorded for this transcript.'));
  } else {
    for (const storyItem of userStories) {
      const data = storyItem.itemData as {
        story?: string;
        acceptanceCriteria?: string[];
        relatedRequirementCodes?: string[];
      };
      children.push(
        new Paragraph({
          spacing: { before: 160, after: 60 },
          children: [
            new TextRun({
              text: `${storyItem.displayCode}: `,
              bold: true,
              size: 22,
              color: '302B35',
              font: 'Calibri',
            }),
            new TextRun({
              text: String(data.story || ''),
              bold: true,
              size: 22,
              color: '302B35',
              font: 'Calibri',
            }),
          ],
        }),
      );
      const relatedText =
        Array.isArray(data.relatedRequirementCodes) && data.relatedRequirementCodes.length > 0
          ? ` · Related: ${data.relatedRequirementCodes.join(', ')}`
          : '';
      children.push(
        new Paragraph({
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: `Status: ${formatStatusLabel(storyItem.reviewStatus)} · Source: ${formatSourceRefs(storyItem.sourceLines)}${relatedText}`,
              size: 18,
              color: '766C76',
              font: 'Calibri',
            }),
          ],
        }),
      );
      const criteria = Array.isArray(data.acceptanceCriteria) ? data.acceptanceCriteria : [];
      for (const criterion of criteria) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 40 },
            children: [
              new TextRun({
                text: String(criterion),
                size: 20,
                color: '302B35',
                font: 'Calibri',
              }),
            ],
          }),
        );
      }
    }
  }

  // 7. Open Questions & Ambiguities
  children.push(buildSectionHeading('7. Open Questions & Ambiguities'));
  if (openQuestions.length === 0) {
    children.push(buildEmptyNotice('No open questions or ambiguities recorded for this transcript.'));
  } else {
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
        },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              makeTableCell('ID', true, 'F1E8B9'),
              makeTableCell('Question', true, 'F1E8B9'),
              makeTableCell('Ambiguity Context & Link', true, 'F1E8B9'),
              makeTableCell('Source', true, 'F1E8B9'),
              makeTableCell('Status', true, 'F1E8B9'),
            ],
          }),
          ...openQuestions.map((qItem) => {
            const data = qItem.itemData as {
              question?: string;
              ambiguityReason?: string;
              relatedCode?: string;
            };
            const contextText = data.relatedCode
              ? `${String(data.ambiguityReason || '')}\nRelated: ${data.relatedCode}`
              : String(data.ambiguityReason || '');
            return new TableRow({
              children: [
                makeTableCell(qItem.displayCode, true),
                makeTableCell(String(data.question || '')),
                makeTableCell(contextText),
                makeTableCell(formatSourceRefs(qItem.sourceLines)),
                makeTableCell(formatStatusLabel(qItem.reviewStatus)),
              ],
            });
          }),
        ],
      }),
    );
  }

  // 8. Stakeholders
  children.push(buildSectionHeading('8. Stakeholders & Influence'));
  if (stakeholders.length === 0) {
    children.push(buildEmptyNotice('No stakeholders recorded for this transcript.'));
  } else {
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'D8D0DC' },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E7E0EB' },
        },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              makeTableCell('ID', true, 'DCE7F2'),
              makeTableCell('Stakeholder', true, 'DCE7F2'),
              makeTableCell('Interest & Statements', true, 'DCE7F2'),
              makeTableCell('Influence', true, 'DCE7F2'),
              makeTableCell('Source', true, 'DCE7F2'),
            ],
          }),
          ...stakeholders.map((shItem) => {
            const data = shItem.itemData as {
              nameOrRole?: string;
              interest?: string;
              statements?: string[];
              relatedRequirements?: string[];
              conflicts?: string[];
              influence?: string;
            };
            const details: string[] = [String(data.interest || '')];
            if (Array.isArray(data.statements) && data.statements.length > 0) {
              details.push(`Statements: ${data.statements.join(' | ')}`);
            }
            if (Array.isArray(data.relatedRequirements) && data.relatedRequirements.length > 0) {
              details.push(`Requirements: ${data.relatedRequirements.join(', ')}`);
            }
            if (Array.isArray(data.conflicts) && data.conflicts.length > 0) {
              details.push(`Conflicts: ${data.conflicts.join(', ')}`);
            }
            return new TableRow({
              children: [
                makeTableCell(shItem.displayCode, true),
                makeTableCell(String(data.nameOrRole || '')),
                makeTableCell(details.join('\n')),
                makeTableCell(String(data.influence || 'unspecified').toUpperCase()),
                makeTableCell(formatSourceRefs(shItem.sourceLines)),
              ],
            });
          }),
        ],
      }),
    );
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 360 },
      children: [
        new TextRun({
          text: 'End of ReqLens Specification Document',
          size: 18,
          color: '766C76',
          font: 'Calibri',
        }),
      ],
    }),
  );

  const doc = new Document({
    creator: 'ReqLens',
    title: `${project.name} - ${transcript.title}`,
    description: 'Software Requirements Specification exported from ReqLens',
    sections: [{ children }],
  });

  const buffer = await Packer.toBuffer(doc);
  const safeBase = sanitizeDownloadFilename(`${project.name}_${transcript.title}`);
  return {
    buffer,
    filename: `${safeBase}_ReqLens.docx`,
  };
}
