export type PrincipleKind = 'product' | 'design' | 'security';

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export type OutputFormat = 'text' | 'json' | 'markdown';

export type FailOnLevel = Severity | 'none';

export const PRINCIPLE_FILES: Record<PrincipleKind, string> = {
  product: 'docs/PRODUCT.md',
  design: 'docs/DESIGN.md',
  security: 'docs/SECURITY.md',
};

export const PRINCIPLE_ORDER: readonly PrincipleKind[] = ['product', 'design', 'security'];

export const AGENT_CONTEXT_FILES = ['CLAUDE.md', 'AGENTS.md', '.cursorrules'] as const;

export const DEFAULT_CREATED_AGENT_FILES = ['CLAUDE.md', 'AGENTS.md'] as const;

export const MARKER_START = '<!-- pds-init:start -->';
export const MARKER_END = '<!-- pds-init:end -->';

export const SEVERITY_RANK: Record<Severity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export type SecuritySignalKey =
  | 'auth'
  | 'secrets'
  | 'database'
  | 'network'
  | 'crypto'
  | 'exec'
  | 'fileUpload'
  | 'payments'
  | 'webhooks';

export interface SecuritySignalSummary {
  key: SecuritySignalKey;
  label: string;
  detected: boolean;
  evidence: string[];
}

export interface RepoScan {
  rootDir: string;
  name: string;
  description: string;
  version?: string;
  languages: string[];
  frameworks: string[];
  uiStack: string[];
  packageManager?: string;
  manifests: string[];
  directories: string[];
  dependencies: string[];
  devDependencies: string[];
  securitySignals: Record<SecuritySignalKey, SecuritySignalSummary>;
  hasUI: boolean;
  hasTests: boolean;
  hasCI: boolean;
  isGitRepo: boolean;
  gitBranch?: string;
  existingDocs: Record<PrincipleKind, boolean>;
  existingAgentFiles: string[];
  readmeSummary?: string;
}

export interface InitAnswers {
  projectGoal?: string;
  nonGoals?: string;
  targetUser?: string;
  designAesthetic?: string;
  designAntiPatterns?: string;
  securityBoundaries?: string;
  securityOutOfScope?: string;
}

export interface ForbidPatternRule {
  id: string;
  pattern: string;
  flags?: string;
  message: string;
  severity: Severity;
  files?: string[];
  principle: PrincipleKind;
  source: string;
}

export interface ProtectedPathRule {
  id: string;
  path: string;
  message: string;
  severity: Severity;
  principle: PrincipleKind;
  source: string;
}

export interface RequiredFileRule {
  id: string;
  path: string;
  message: string;
  severity: Severity;
  principle: PrincipleKind;
  source: string;
}

export interface ForbidDepRule {
  id: string;
  name: string;
  message: string;
  severity: Severity;
  principle: PrincipleKind;
  source: string;
}

export interface ParsedDirective {
  principle: PrincipleKind;
  kind: 'never' | 'must';
  text: string;
  line: number;
  source: string;
}

export interface ParsedPrincipleDoc {
  kind: PrincipleKind;
  relativePath: string;
  exists: boolean;
  raw: string;
  body: string;
  frontmatter: Record<string, unknown>;
  updated?: string;
  forbidPatterns: ForbidPatternRule[];
  protectedPaths: ProtectedPathRule[];
  requiredFiles: RequiredFileRule[];
  forbidDeps: ForbidDepRule[];
  disableBuiltinRules: boolean;
  ignorePaths: string[];
  directives: ParsedDirective[];
  placeholders: string[];
  wordCount: number;
  warnings: string[];
}

export interface DiffLine {
  type: 'add' | 'del' | 'context';
  content: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

export interface DiffFile {
  path: string;
  oldPath?: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  binary: boolean;
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
}

export interface DiffResult {
  source: string;
  raw: string;
  files: DiffFile[];
  totalAdditions: number;
  totalDeletions: number;
}

export interface Finding {
  id: string;
  severity: Severity;
  principle: PrincipleKind;
  engine: 'builtin' | 'rule' | 'ai';
  file: string;
  line?: number;
  message: string;
  snippet?: string;
  suggestion?: string;
  source?: string;
}

export interface CheckStats {
  filesChanged: number;
  additions: number;
  deletions: number;
  total: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  docsLoaded: PrincipleKind[];
  customRulesCount: number;
  directivesCount: number;
}

export interface AiReviewResult {
  enabled: boolean;
  provider?: 'anthropic' | 'openai';
  model?: string;
  summary?: string;
  findingsCount: number;
  skippedReason?: string;
  error?: string;
}

export interface CheckReport {
  schemaVersion: 1;
  ok: boolean;
  failOn: FailOnLevel;
  diffSource: string;
  stats: CheckStats;
  findings: Finding[];
  aiReview: AiReviewResult;
  warnings: string[];
}

export interface DoctorDocStatus {
  kind: PrincipleKind;
  path: string;
  exists: boolean;
  wordCount: number;
  placeholderCount: number;
  placeholders: string[];
  structuredRulesCount: number;
  directivesCount: number;
  hasFrontmatter: boolean;
  lastUpdated?: string;
  lastCommitDate?: string;
  commitsSinceUpdate: number;
  daysSinceUpdate?: number;
  stale: boolean;
  warnings: string[];
}

export interface DoctorAgentStatus {
  file: string;
  exists: boolean;
  hasMarkers: boolean;
  referencesAllDocs: boolean;
  missingRefs: string[];
}

export interface DoctorDimension {
  key: 'presence' | 'completeness' | 'rules' | 'agents' | 'freshness';
  label: string;
  score: number;
  maxScore: number;
  summary: string;
}

export interface DoctorReport {
  schemaVersion: 1;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  isGitRepo: boolean;
  dimensions: DoctorDimension[];
  docs: DoctorDocStatus[];
  agentFiles: DoctorAgentStatus[];
  recommendations: string[];
}

export interface FileActionResult {
  path: string;
  action: 'created' | 'updated' | 'overwritten' | 'skipped' | 'error';
  reason?: string;
  content?: string;
}
