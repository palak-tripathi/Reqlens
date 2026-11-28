import crypto from 'node:crypto';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import * as schema from '../src/db/schema.ts';

type Row = Record<string, unknown>;

interface TableMeta {
  sqlName: string;
  rows: Row[];
  sqlColToProp: Record<string, string>;
  propToSqlCol: Record<string, string>;
}

const dialect = new PgDialect();

function buildTableMeta(tableObj: Record<string, any>, sqlName: string): TableMeta {
  const sqlColToProp: Record<string, string> = {};
  const propToSqlCol: Record<string, string> = {};

  for (const [prop, col] of Object.entries(tableObj)) {
    if (col && typeof col === 'object' && 'name' in col && typeof col.name === 'string') {
      sqlColToProp[col.name] = prop;
      propToSqlCol[prop] = col.name;
    }
  }

  return {
    sqlName,
    rows: [],
    sqlColToProp,
    propToSqlCol,
  };
}

export function createInMemoryDrizzleDb() {
  const tables = new Map<unknown, TableMeta>();
  const tablesBySqlName = new Map<string, TableMeta>();

  const register = (tableRef: any, sqlName: string) => {
    const meta = buildTableMeta(tableRef, sqlName);
    tables.set(tableRef, meta);
    tablesBySqlName.set(sqlName, meta);
    return meta;
  };

  const usersMeta = register(schema.users, 'users');
  const passwordResetsMeta = register(schema.passwordResets, 'password_resets');
  const projectsMeta = register(schema.projects, 'projects');
  const transcriptsMeta = register(schema.transcripts, 'transcripts');
  const extractedItemsMeta = register(schema.extractedItems, 'extracted_items');
  const apiKeysMeta = register(schema.apiKeys, 'api_keys');
  const webhooksMeta = register(schema.webhooks, 'webhooks');

  function resolveMeta(tableRef: unknown): TableMeta {
    const meta = tables.get(tableRef);
    if (!meta) {
      throw new Error('Unknown Drizzle table reference in in-memory test adapter.');
    }
    return meta;
  }

  function resolveFieldValue(row: Row, primaryMeta: TableMeta, joinedMeta: TableMeta | null, ident: string): unknown {
    // Handles `"table"."col"` or `"col"`
    const parts = ident.split('.').map((p) => p.replace(/^"|"$/g, ''));
    if (parts.length === 2) {
      const [tbl, col] = parts;
      if (tbl === primaryMeta.sqlName) {
        const prop = primaryMeta.sqlColToProp[col] ?? col;
        return row[prop];
      }
      if (joinedMeta && tbl === joinedMeta.sqlName) {
        const prop = joinedMeta.sqlColToProp[col] ?? col;
        return row[`__join_${joinedMeta.sqlName}_${prop}`];
      }
    } else if (parts.length === 1) {
      const col = parts[0];
      const prop = primaryMeta.sqlColToProp[col] ?? col;
      return row[prop];
    }
    return undefined;
  }

  function evaluateCondition(
    cond: SQL | undefined,
    row: Row,
    primaryMeta: TableMeta,
    joinedMeta: TableMeta | null = null,
  ): boolean {
    if (!cond) return true;
    const { sql, params } = dialect.sqlToQuery(cond);

    const evalSql = (expr: string): boolean => {
      let trimmed = expr.trim();
      while (trimmed.startsWith('(') && trimmed.endsWith(')')) {
        // Strip matching outer parentheses only if they enclose the whole expression
        let depth = 0;
        let enclosesWhole = true;
        for (let i = 0; i < trimmed.length; i++) {
          if (trimmed[i] === '(') depth++;
          else if (trimmed[i] === ')') {
            depth--;
            if (depth === 0 && i < trimmed.length - 1) {
              enclosesWhole = false;
              break;
            }
          }
        }
        if (enclosesWhole) {
          trimmed = trimmed.slice(1, -1).trim();
        } else {
          break;
        }
      }

      // Split top-level ` and `
      const andParts: string[] = [];
      let depth = 0;
      let lastIdx = 0;
      for (let i = 0; i < trimmed.length; i++) {
        if (trimmed[i] === '(') depth++;
        else if (trimmed[i] === ')') depth--;
        else if (depth === 0 && trimmed.slice(i, i + 5).toLowerCase() === ' and ') {
          andParts.push(trimmed.slice(lastIdx, i));
          lastIdx = i + 5;
          i += 4;
        }
      }
      if (andParts.length > 0) {
        andParts.push(trimmed.slice(lastIdx));
        return andParts.every((part) => evalSql(part));
      }

      // lower("users"."email") = $1
      const lowerEqMatch = trimmed.match(/^lower\(([^)]+)\)\s*=\s*\$(\d+)$/i);
      if (lowerEqMatch) {
        const val = resolveFieldValue(row, primaryMeta, joinedMeta, lowerEqMatch[1].trim());
        const paramVal = params[Number.parseInt(lowerEqMatch[2], 10) - 1];
        return String(val ?? '').toLowerCase() === String(paramVal ?? '').toLowerCase();
      }

      // "col" is null
      const isNullMatch = trimmed.match(/^(.+?)\s+is\s+null$/i);
      if (isNullMatch) {
        const val = resolveFieldValue(row, primaryMeta, joinedMeta, isNullMatch[1].trim());
        return val === null || val === undefined;
      }

      // "col" in ($1, $2)
      const inMatch = trimmed.match(/^(.+?)\s+in\s+\(([^)]+)\)$/i);
      if (inMatch) {
        const val = resolveFieldValue(row, primaryMeta, joinedMeta, inMatch[1].trim());
        const paramRefs = inMatch[2].split(',').map((s) => s.trim());
        const allowed = paramRefs.map((ref) => {
          const pMatch = ref.match(/^\$(\d+)$/);
          return pMatch ? params[Number.parseInt(pMatch[1], 10) - 1] : ref;
        });
        return allowed.includes(val);
      }

      // "col" <> $1
      const neMatch = trimmed.match(/^(.+?)\s*<>\s*\$(\d+)$/);
      if (neMatch) {
        const val = resolveFieldValue(row, primaryMeta, joinedMeta, neMatch[1].trim());
        const paramVal = params[Number.parseInt(neMatch[2], 10) - 1];
        return val !== paramVal;
      }

      // "col" = $1
      const eqMatch = trimmed.match(/^(.+?)\s*=\s*\$(\d+)$/);
      if (eqMatch) {
        const val = resolveFieldValue(row, primaryMeta, joinedMeta, eqMatch[1].trim());
        const paramVal = params[Number.parseInt(eqMatch[2], 10) - 1];
        return val === paramVal;
      }

      throw new Error(`Unsupported SQL condition in test DB adapter: ${trimmed}`);
    };

    return evalSql(sql);
  }

  function applyProjection(
    row: Row,
    selection: Record<string, any> | undefined,
    primaryMeta: TableMeta,
    joinedMeta: TableMeta | null,
  ): Row {
    if (!selection) {
      const out: Row = {};
      for (const prop of Object.keys(primaryMeta.propToSqlCol)) {
        out[prop] = row[prop] ?? null;
      }
      return out;
    }

    const projected: Row = {};
    for (const [alias, expr] of Object.entries(selection)) {
      if (expr && typeof expr === 'object' && 'name' in expr && 'table' in expr) {
        const exprTable = resolveMeta(expr.table);
        const prop = exprTable.sqlColToProp[expr.name] ?? expr.name;
        if (exprTable === primaryMeta) {
          projected[alias] = row[prop] ?? null;
        } else if (joinedMeta && exprTable === joinedMeta) {
          projected[alias] = row[`__join_${joinedMeta.sqlName}_${prop}`] ?? null;
        }
      }
    }
    return projected;
  }

  function compareOrder(
    a: Row,
    b: Row,
    orderClauses: SQL[],
    primaryMeta: TableMeta,
    joinedMeta: TableMeta | null,
  ): number {
    for (const clause of orderClauses) {
      const { sql } = dialect.sqlToQuery(clause);
      const descMatch = sql.trim().match(/^(.+?)\s+(asc|desc)$/i);
      const ident = descMatch ? descMatch[1].trim() : sql.trim();
      const dir = descMatch && descMatch[2].toLowerCase() === 'desc' ? -1 : 1;

      const va = resolveFieldValue(a, primaryMeta, joinedMeta, ident);
      const vb = resolveFieldValue(b, primaryMeta, joinedMeta, ident);

      const na = va instanceof Date ? va.getTime() : typeof va === 'number' ? va : String(va ?? '');
      const nb = vb instanceof Date ? vb.getTime() : typeof vb === 'number' ? vb : String(vb ?? '');

      if (na < nb) return -1 * dir;
      if (na > nb) return 1 * dir;
    }
    return 0;
  }

  function cascadeDeleteProject(projectId: string) {
    transcriptsMeta.rows = transcriptsMeta.rows.filter((t) => t.projectId !== projectId);
    extractedItemsMeta.rows = extractedItemsMeta.rows.filter((i) => i.projectId !== projectId);
  }

  function cascadeDeleteTranscript(transcriptId: string) {
    extractedItemsMeta.rows = extractedItemsMeta.rows.filter((i) => i.transcriptId !== transcriptId);
  }

  function cascadeDeleteUser(userId: string) {
    passwordResetsMeta.rows = passwordResetsMeta.rows.filter((r) => r.userId !== userId);
    projectsMeta.rows = projectsMeta.rows.filter((p) => p.userId !== userId);
    transcriptsMeta.rows = transcriptsMeta.rows.filter((t) => t.userId !== userId);
    extractedItemsMeta.rows = extractedItemsMeta.rows.filter((i) => i.userId !== userId);
    apiKeysMeta.rows = apiKeysMeta.rows.filter((k) => k.userId !== userId);
    webhooksMeta.rows = webhooksMeta.rows.filter((w) => w.userId !== userId);
  }

  function applyRowDefaults(meta: TableMeta, input: Row): Row {
    const now = new Date();
    const row: Row = { ...input };
    if (!row.id) row.id = crypto.randomUUID();
    if ('createdAt' in meta.propToSqlCol && !row.createdAt) row.createdAt = now;
    if ('updatedAt' in meta.propToSqlCol && !row.updatedAt) row.updatedAt = now;

    if (meta === usersMeta) {
      if (row.passwordHash === undefined) row.passwordHash = null;
      if (row.authProvider === undefined) row.authProvider = 'google';
      if (row.emailVerified === undefined) row.emailVerified = true;
    } else if (meta === projectsMeta) {
      if (row.description === undefined) row.description = '';
    } else if (meta === transcriptsMeta) {
      if (row.processingStatus === undefined) row.processingStatus = 'pending';
      if (row.errorMessage === undefined) row.errorMessage = null;
    } else if (meta === extractedItemsMeta) {
      if (row.reviewStatus === undefined) row.reviewStatus = 'pending';
      if (row.sortOrder === undefined) row.sortOrder = 0;
    } else if (meta === webhooksMeta) {
      if (row.headerName === undefined) row.headerName = 'X-ReqLens-Token';
      if (row.encryptedSecret === undefined) row.encryptedSecret = null;
      if (row.secretHint === undefined) row.secretHint = null;
      if (row.lastTriggeredAt === undefined) row.lastTriggeredAt = null;
    } else if (meta === apiKeysMeta) {
      if (row.lastUsedAt === undefined) row.lastUsedAt = null;
    } else if (meta === passwordResetsMeta) {
      if (row.usedAt === undefined) row.usedAt = null;
    }
    return row;
  }

  const dbApi: any = {
    select(selection?: Record<string, any>) {
      let primaryMeta: TableMeta | null = null;
      let joinedMeta: TableMeta | null = null;
      let joinOnSql: SQL | undefined;
      let whereSql: SQL | undefined;
      let orderClauses: SQL[] = [];
      let limitVal: number | null = null;

      const executeSelect = async () => {
        if (!primaryMeta) return [];

        let combinedRows: Row[] = [];
        if (joinedMeta && joinOnSql) {
          const { sql } = dialect.sqlToQuery(joinOnSql);
          const match = sql.match(/("[^"]+"\."[^"]+")\s*=\s*("[^"]+"\."[^"]+")/);
          if (!match) throw new Error(`Unsupported join predicate: ${sql}`);
          const [left, right] = [match[1], match[2]];

          for (const pRow of primaryMeta.rows) {
            for (const jRow of joinedMeta.rows) {
              const merge: Row = { ...pRow };
              for (const [k, v] of Object.entries(jRow)) {
                merge[`__join_${joinedMeta.sqlName}_${k}`] = v;
              }
              const lVal = resolveFieldValue(merge, primaryMeta, joinedMeta, left);
              const rVal = resolveFieldValue(merge, primaryMeta, joinedMeta, right);
              if (lVal === rVal) {
                combinedRows.push(merge);
              }
            }
          }
        } else {
          combinedRows = primaryMeta.rows.map((r) => ({ ...r }));
        }

        let filtered = combinedRows.filter((r) =>
          evaluateCondition(whereSql, r, primaryMeta!, joinedMeta),
        );

        // Handle count() aggregate selection (single row)
        if (selection) {
          const hasCount = Object.values(selection).some((expr) => {
            if (!expr || typeof expr !== 'object' || ('name' in expr && 'table' in expr)) return false;
            try {
              return dialect.sqlToQuery(expr as SQL).sql.toLowerCase().includes('count(');
            } catch {
              return false;
            }
          });
          if (hasCount) {
            const countRow: Row = {};
            for (const alias of Object.keys(selection)) {
              countRow[alias] = filtered.length;
            }
            return [countRow];
          }
        }

        if (orderClauses.length > 0) {
          filtered = filtered.sort((a, b) =>
            compareOrder(a, b, orderClauses, primaryMeta!, joinedMeta),
          );
        }

        if (limitVal !== null) {
          filtered = filtered.slice(0, limitVal);
        }

        return filtered.map((r) => applyProjection(r, selection, primaryMeta!, joinedMeta));
      };

      const builder: any = {
        from(tableRef: unknown) {
          primaryMeta = resolveMeta(tableRef);
          return builder;
        },
        innerJoin(tableRef: unknown, onExpr: SQL) {
          joinedMeta = resolveMeta(tableRef);
          joinOnSql = onExpr;
          return builder;
        },
        where(expr: SQL) {
          whereSql = expr;
          return builder;
        },
        orderBy(...clauses: SQL[]) {
          orderClauses = clauses;
          return builder;
        },
        limit(n: number) {
          limitVal = n;
          return builder;
        },
        then(onFulfilled: any, onRejected: any) {
          return executeSelect().then(onFulfilled, onRejected);
        },
      };

      return builder;
    },

    insert(tableRef: unknown) {
      const meta = resolveMeta(tableRef);
      let valuesInput: Row[] = [];
      let conflictConfig: { target: any; set: Row } | null = null;
      let returningSelection: Record<string, any> | undefined;
      let hasReturning = false;

      const executeInsert = async () => {
        const results: Row[] = [];
        for (const item of valuesInput) {
          const normalized = applyRowDefaults(meta, item);
          if (conflictConfig && conflictConfig.target?.name) {
            const targetProp = meta.sqlColToProp[conflictConfig.target.name] ?? conflictConfig.target.name;
            const existing = meta.rows.find((r) => r[targetProp] === normalized[targetProp]);
            if (existing) {
              Object.assign(existing, conflictConfig.set);
              results.push({ ...existing });
              continue;
            }
          }
          meta.rows.push(normalized);
          results.push({ ...normalized });
        }

        if (!hasReturning) return undefined;
        return results.map((r) => applyProjection(r, returningSelection, meta, null));
      };

      const builder: any = {
        values(input: Row | Row[]) {
          valuesInput = Array.isArray(input) ? input : [input];
          return builder;
        },
        onConflictDoUpdate(cfg: { target: any; set: Row }) {
          conflictConfig = cfg;
          return builder;
        },
        returning(sel?: Record<string, any>) {
          hasReturning = true;
          returningSelection = sel;
          return builder;
        },
        then(onFulfilled: any, onRejected: any) {
          return executeInsert().then(onFulfilled, onRejected);
        },
      };

      return builder;
    },

    update(tableRef: unknown) {
      const meta = resolveMeta(tableRef);
      let patchData: Row = {};
      let whereSql: SQL | undefined;
      let returningSelection: Record<string, any> | undefined;
      let hasReturning = false;

      const executeUpdate = async () => {
        const updatedRows: Row[] = [];
        for (const row of meta.rows) {
          if (evaluateCondition(whereSql, row, meta, null)) {
            Object.assign(row, patchData);
            updatedRows.push({ ...row });
          }
        }
        if (!hasReturning) return undefined;
        return updatedRows.map((r) => applyProjection(r, returningSelection, meta, null));
      };

      const builder: any = {
        set(patch: Row) {
          patchData = patch;
          return builder;
        },
        where(expr: SQL) {
          whereSql = expr;
          return builder;
        },
        returning(sel?: Record<string, any>) {
          hasReturning = true;
          returningSelection = sel;
          return builder;
        },
        then(onFulfilled: any, onRejected: any) {
          return executeUpdate().then(onFulfilled, onRejected);
        },
      };

      return builder;
    },

    delete(tableRef: unknown) {
      const meta = resolveMeta(tableRef);
      let whereSql: SQL | undefined;
      let returningSelection: Record<string, any> | undefined;
      let hasReturning = false;

      const executeDelete = async () => {
        const kept: Row[] = [];
        const removed: Row[] = [];
        for (const row of meta.rows) {
          if (evaluateCondition(whereSql, row, meta, null)) {
            removed.push(row);
          } else {
            kept.push(row);
          }
        }
        meta.rows = kept;

        for (const row of removed) {
          if (meta === projectsMeta && typeof row.id === 'string') {
            cascadeDeleteProject(row.id);
          } else if (meta === transcriptsMeta && typeof row.id === 'string') {
            cascadeDeleteTranscript(row.id);
          } else if (meta === usersMeta && typeof row.id === 'string') {
            cascadeDeleteUser(row.id);
          }
        }

        if (!hasReturning) return undefined;
        return removed.map((r) => applyProjection(r, returningSelection, meta, null));
      };

      const builder: any = {
        where(expr: SQL) {
          whereSql = expr;
          return builder;
        },
        returning(sel?: Record<string, any>) {
          hasReturning = true;
          returningSelection = sel;
          return builder;
        },
        then(onFulfilled: any, onRejected: any) {
          return executeDelete().then(onFulfilled, onRejected);
        },
      };

      return builder;
    },

    async transaction<T>(callback: (tx: typeof dbApi) => Promise<T>): Promise<T> {
      const snapshots = new Map<TableMeta, Row[]>();
      for (const meta of tables.values()) {
        snapshots.set(
          meta,
          meta.rows.map((r) => ({ ...r })),
        );
      }
      try {
        return await callback(dbApi);
      } catch (err) {
        for (const [meta, snapshot] of snapshots.entries()) {
          meta.rows = snapshot;
        }
        throw err;
      }
    },
  };

  return dbApi;
}
