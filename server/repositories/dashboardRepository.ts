import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb } from '../../src/db/index.ts';
import { extractedItems, projects, transcripts } from '../../src/db/schema.ts';
import { listProjectsForUser, type ProjectSummary } from './projectRepository.ts';

export interface DashboardStats {
  totalProjects: number;
  totalTranscripts: number;
  totalExtractedItems: number;
  pendingReviews: number;
  approvedItems: number;
}

export interface ActivityEvent {
  id: string;
  kind: 'project' | 'transcript' | 'review';
  title: string;
  detail: string;
  timestamp: string;
  projectId: string;
  transcriptId?: string;
}

export interface DashboardSummary {
  stats: DashboardStats;
  recentProjects: ProjectSummary[];
  recentActivity: ActivityEvent[];
}

export async function getDashboardSummaryForUser(userId: string): Promise<DashboardSummary> {
  const db = getDb();

  try {
    const [allProjects, allTranscripts, allItems, recentReviewedItems] = await Promise.all([
      listProjectsForUser(userId),
      db
        .select({
          id: transcripts.id,
          projectId: transcripts.projectId,
          title: transcripts.title,
          processingStatus: transcripts.processingStatus,
          updatedAt: transcripts.updatedAt,
          projectName: projects.name,
        })
        .from(transcripts)
        .innerJoin(projects, eq(transcripts.projectId, projects.id))
        .where(eq(transcripts.userId, userId))
        .orderBy(desc(transcripts.updatedAt)),
      db
        .select({
          id: extractedItems.id,
          reviewStatus: extractedItems.reviewStatus,
        })
        .from(extractedItems)
        .where(eq(extractedItems.userId, userId)),
      db
        .select({
          id: extractedItems.id,
          displayCode: extractedItems.displayCode,
          reviewStatus: extractedItems.reviewStatus,
          updatedAt: extractedItems.updatedAt,
          projectId: extractedItems.projectId,
          transcriptId: extractedItems.transcriptId,
          transcriptTitle: transcripts.title,
        })
        .from(extractedItems)
        .innerJoin(transcripts, eq(extractedItems.transcriptId, transcripts.id))
        .where(
          and(
            eq(extractedItems.userId, userId),
            inArray(extractedItems.reviewStatus, ['approved', 'rejected']),
          ),
        )
        .orderBy(desc(extractedItems.updatedAt))
        .limit(6),
    ]);

    const recentProjects = allProjects.slice(0, 6);
    const activityEvents: ActivityEvent[] = [];

    for (const row of allTranscripts.slice(0, 8)) {
      const statusLabel =
        row.processingStatus === 'completed'
          ? 'Extraction completed'
          : row.processingStatus === 'failed'
            ? 'Extraction failed'
            : row.processingStatus === 'processing'
              ? 'Analyzing transcript'
              : 'Transcript added';

      activityEvents.push({
        id: `tx-${row.id}`,
        kind: 'transcript',
        title: `${statusLabel}: ${row.title}`,
        detail: row.projectName,
        timestamp: row.updatedAt.toISOString(),
        projectId: row.projectId,
        transcriptId: row.id,
      });
    }

    for (const item of recentReviewedItems) {
      activityEvents.push({
        id: `item-${item.id}`,
        kind: 'review',
        title: `${item.displayCode} marked ${item.reviewStatus}`,
        detail: item.transcriptTitle,
        timestamp: item.updatedAt.toISOString(),
        projectId: item.projectId,
        transcriptId: item.transcriptId,
      });
    }

    for (const proj of recentProjects.slice(0, 4)) {
      activityEvents.push({
        id: `proj-${proj.id}`,
        kind: 'project',
        title: `Project active: ${proj.name}`,
        detail: `${proj.transcriptCount} ${proj.transcriptCount === 1 ? 'transcript' : 'transcripts'}`,
        timestamp: proj.createdAt,
        projectId: proj.id,
      });
    }

    activityEvents.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );

    const pendingReviews = allItems.filter(
      (i) => i.reviewStatus === 'pending' || i.reviewStatus === 'unverified',
    ).length;
    const approvedItems = allItems.filter((i) => i.reviewStatus === 'approved').length;

    return {
      stats: {
        totalProjects: allProjects.length,
        totalTranscripts: allTranscripts.length,
        totalExtractedItems: allItems.length,
        pendingReviews,
        approvedItems,
      },
      recentProjects,
      recentActivity: activityEvents.slice(0, 10),
    };
  } catch (error) {
    console.error('Database query failed (getDashboardSummaryForUser):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
