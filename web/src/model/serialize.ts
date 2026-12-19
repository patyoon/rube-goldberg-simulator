/**
 * Loading and saving the app state (local storage and JSON export/import).
 * Everything coming in is validated; nothing is trusted.
 */
import { AppState, SCHEMA_VERSION } from "./schema";

export interface ValidationIssue {
  /** Dotted path into the document, e.g. "history.entries.0.snapshot.scene.elements.2.slope". */
  path: string;
  message: string;
}

export type LoadResult =
  | { ok: true; state: AppState }
  | { ok: false; issues: ValidationIssue[] };

/**
 * Upgrades older saved documents to the current schema version. Version 1 is
 * the first, so there is nothing to upgrade yet; add a step per version here.
 */
function migrate(doc: unknown): unknown {
  return doc;
}

export function loadState(json: string): LoadResult {
  let doc: unknown;
  try {
    doc = JSON.parse(json);
  } catch (e) {
    return { ok: false, issues: [{ path: "", message: `not valid JSON: ${(e as Error).message}` }] };
  }
  const version = (doc as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof version !== "number") {
    return { ok: false, issues: [{ path: "schemaVersion", message: "missing schemaVersion" }] };
  }
  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      issues: [
        {
          path: "schemaVersion",
          message: `saved with a newer version (${version}) than this app supports (${SCHEMA_VERSION})`,
        },
      ],
    };
  }
  const parsed = AppState.safeParse(migrate(doc));
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    };
  }
  return { ok: true, state: parsed.data };
}

export function saveState(state: AppState): string {
  return JSON.stringify(AppState.parse(state), null, 2);
}
