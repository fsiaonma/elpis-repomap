import {
  REPORT_SCHEMA_VERSION,
  Report,
  ReportLanguage,
  ReportRepo,
  ReportSection,
  ReportSections,
  SECTION_KEYS,
  SectionKey,
} from './types';

/** A report file that this version cannot read. */
export class ReportFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReportFormatError';
  }
}

export interface ReportInit {
  id: string;
  createdAt: string;
  language: ReportLanguage;
  repo: ReportRepo;
}

/** A report with nothing in it yet: every section pending. */
export function createReport(init: ReportInit): Report {
  const sections = {} as Record<SectionKey, ReportSection>;
  for (const key of SECTION_KEYS) {
    sections[key] = { status: 'pending', claimIds: [], graphIds: [] };
  }

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    id: init.id,
    createdAt: init.createdAt,
    language: init.language,
    repo: init.repo,
    sections: sections as ReportSections,
    claims: [],
    rejected: [],
    graphs: [],
    snippets: [],
    stats: { claims: { static: 0, inferred: 0, verified: 0 }, rejected: 0 },
  };
}

/**
 * Accept parsed JSON as a report, or say why not. Only the version is
 * checked: a report written by another schema version must not be rendered as
 * if it were this one.
 */
export function parseReport(value: unknown): Report {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ReportFormatError('Not a report: expected a JSON object.');
  }
  const version = (value as { schemaVersion?: unknown }).schemaVersion;
  if (version === undefined) {
    throw new ReportFormatError('Not a report: schemaVersion is missing.');
  }
  if (version !== REPORT_SCHEMA_VERSION) {
    throw new ReportFormatError(
      `This report uses schema version ${String(version)}; this version of elpis-repomap reads version ${REPORT_SCHEMA_VERSION}.`,
    );
  }
  return value as Report;
}
