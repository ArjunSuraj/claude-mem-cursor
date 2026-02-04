/**
 * Memvid Mind - Type Definitions
 *
 * Core types for Claude Code memory persistence.
 */

/** Observation captured from tool use */
export interface Observation {
  id: string;
  timestamp: number;
  type: ObservationType;
  tool?: string;
  summary: string;
  content: string;
  metadata?: ObservationMetadata;
}

/** Types of observations */
export type ObservationType =
  | "discovery"      // New information discovered
  | "decision"       // Decision made
  | "problem"        // Problem identified
  | "solution"       // Solution implemented
  | "pattern"        // Pattern recognized
  | "warning"        // Warning or concern
  | "success"        // Successful outcome
  | "refactor"       // Code refactored
  | "bugfix"         // Bug fixed
  | "feature";       // Feature added

/** Metadata attached to observations */
export interface ObservationMetadata {
  files?: string[];
  functions?: string[];
  error?: string;
  confidence?: number;
  tags?: string[];
  sessionId?: string;
  [key: string]: unknown;  // Allow additional properties
}

/** Session summary stored at end of session */
export interface SessionSummary {
  id: string;
  startTime: number;
  endTime: number;
  observationCount: number;
  keyDecisions: string[];
  filesModified: string[];
  summary: string;
}

/** Context injected at session start */
export interface InjectedContext {
  recentObservations: Observation[];
  relevantMemories: Observation[];
  sessionSummaries: SessionSummary[];
  tokenCount: number;
}

/** Configuration for Memvid Mind */
export interface MindConfig {
  /** Path to the .memvid file (default: .mind.mv2 in project root) */
  memoryPath: string;
  /** Maximum observations to inject at session start */
  maxContextObservations: number;
  /** Maximum tokens for context injection */
  maxContextTokens: number;
  /** Whether to auto-compress observations */
  autoCompress: boolean;
  /** Minimum confidence for storing observations */
  minConfidence: number;
  /** Enable debug logging */
  debug: boolean;
  /** Default search mode for all operations */
  defaultSearchMode: SearchMode;
  /** Enable adaptive retrieval by default */
  defaultAdaptive: boolean;
  /** Default minimum relevancy for adaptive retrieval */
  defaultMinRelevancy: number;
  /** Default adaptive strategy */
  defaultAdaptiveStrategy: AdaptiveStrategy;
}

/** Default configuration */
export const DEFAULT_CONFIG: MindConfig = {
  memoryPath: ".claude/mind.mv2",
  maxContextObservations: 20,
  maxContextTokens: 2000,
  autoCompress: true,
  minConfidence: 0.6,
  debug: false,
  // Search defaults - use hybrid mode with adaptive retrieval
  defaultSearchMode: "auto",
  defaultAdaptive: true,
  defaultMinRelevancy: 0.5,
  defaultAdaptiveStrategy: "combined",
};

/** Hook input from Claude Code or Cursor */
export interface HookInput {
  // Claude Code format
  session_id?: string;
  cwd?: string;
  tool_response?: unknown; // Can be object or string depending on tool

  // Cursor format
  conversation_id?: string;
  generation_id?: string;
  workspace_roots?: string[];
  tool_output?: string; // Cursor uses tool_output instead of tool_response
  user_email?: string;
  cursor_version?: string;
  model?: string;
  duration?: number;
  status?: string;
  loop_count?: number;

  // Common fields
  transcript_path?: string;
  hook_event_name?: string;
  permission_mode?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_use_id?: string;
}

/** Hook output to Claude Code */
export interface HookOutput {
  continue?: boolean;
  result?: string;
  decision?: "block" | "approve" | "modify";
  reason?: string;
  modified_input?: Record<string, unknown>;
}

/** Search mode options */
export type SearchMode = "lex" | "sem" | "auto";

/** Adaptive retrieval strategy */
export type AdaptiveStrategy = "combined" | "cliff" | "elbow" | "relative" | "absolute";

/** Search options for find/ask operations */
export interface SearchOptions {
  /** Number of results to return (default: 10) */
  limit?: number;
  /** Search mode: 'lex' (keyword), 'sem' (semantic), 'auto' (hybrid) */
  mode?: SearchMode;
  /** Enable adaptive retrieval to auto-determine result count */
  adaptive?: boolean;
  /** Minimum relevancy threshold for adaptive (0.0-1.0, default: 0.5) */
  minRelevancy?: number;
  /** Maximum results cap for adaptive (default: 25) */
  maxK?: number;
  /** Adaptive cutoff strategy (default: 'combined') */
  adaptiveStrategy?: AdaptiveStrategy;
}

/** Ask options for Q&A operations */
export interface AskOptions extends SearchOptions {
  /** Return grounding info with the answer */
  includeGrounding?: boolean;
}

/** Grounding information for answer quality */
export interface GroundingInfo {
  /** Grounding score from 0.0 to 1.0 */
  score: number;
  /** Quality label: LOW, MEDIUM, or HIGH */
  label: "LOW" | "MEDIUM" | "HIGH";
  /** Number of sentences in the answer */
  sentenceCount: number;
  /** Sentences supported by context */
  groundedSentences: number;
  /** True if answer may be hallucinated */
  hasWarning: boolean;
  /** Explanation if warning is present */
  warningReason?: string;
}

/** Ask result with answer and optional grounding */
export interface AskResult {
  answer: string;
  grounding?: GroundingInfo;
  /** Source hits used for the answer */
  sources?: MemorySearchResult[];
}

/** Search result from memory */
export interface MemorySearchResult {
  observation: Observation;
  score: number;
  snippet: string;
}

/** Statistics about the mind file */
export interface MindStats {
  totalObservations: number;
  totalSessions: number;
  oldestMemory: number;
  newestMemory: number;
  fileSize: number;
  topTypes: Record<ObservationType, number>;
}
