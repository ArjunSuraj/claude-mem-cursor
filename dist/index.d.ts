/**
 * Memvid Mind - Type Definitions
 *
 * Core types for Claude Code memory persistence.
 */
/** Observation captured from tool use */
interface Observation {
    id: string;
    timestamp: number;
    type: ObservationType;
    tool?: string;
    summary: string;
    content: string;
    metadata?: ObservationMetadata;
}
/** Types of observations */
type ObservationType = "discovery" | "decision" | "problem" | "solution" | "pattern" | "warning" | "success" | "refactor" | "bugfix" | "feature";
/** Metadata attached to observations */
interface ObservationMetadata {
    files?: string[];
    functions?: string[];
    error?: string;
    confidence?: number;
    tags?: string[];
    sessionId?: string;
    [key: string]: unknown;
}
/** Session summary stored at end of session */
interface SessionSummary {
    id: string;
    startTime: number;
    endTime: number;
    observationCount: number;
    keyDecisions: string[];
    filesModified: string[];
    summary: string;
}
/** Context injected at session start */
interface InjectedContext {
    recentObservations: Observation[];
    relevantMemories: Observation[];
    sessionSummaries: SessionSummary[];
    tokenCount: number;
}
/** Configuration for Memvid Mind */
interface MindConfig {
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
declare const DEFAULT_CONFIG: MindConfig;
/** Hook input from Claude Code or Cursor */
interface HookInput {
    session_id?: string;
    cwd?: string;
    tool_response?: unknown;
    conversation_id?: string;
    generation_id?: string;
    workspace_roots?: string[];
    tool_output?: string;
    user_email?: string;
    cursor_version?: string;
    model?: string;
    duration?: number;
    status?: string;
    loop_count?: number;
    transcript_path?: string;
    hook_event_name?: string;
    permission_mode?: string;
    tool_name?: string;
    tool_input?: Record<string, unknown>;
    tool_use_id?: string;
}
/** Hook output to Claude Code */
interface HookOutput {
    continue?: boolean;
    result?: string;
    decision?: "block" | "approve" | "modify";
    reason?: string;
    modified_input?: Record<string, unknown>;
}
/** Search mode options */
type SearchMode = "lex" | "sem" | "auto";
/** Adaptive retrieval strategy */
type AdaptiveStrategy = "combined" | "cliff" | "elbow" | "relative" | "absolute";
/** Search options for find/ask operations */
interface SearchOptions {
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
interface AskOptions extends SearchOptions {
    /** Return grounding info with the answer */
    includeGrounding?: boolean;
}
/** Grounding information for answer quality */
interface GroundingInfo {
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
interface AskResult {
    answer: string;
    grounding?: GroundingInfo;
    /** Source hits used for the answer */
    sources?: MemorySearchResult[];
}
/** Search result from memory */
interface MemorySearchResult {
    observation: Observation;
    score: number;
    snippet: string;
}
/** Statistics about the mind file */
interface MindStats {
    totalObservations: number;
    totalSessions: number;
    oldestMemory: number;
    newestMemory: number;
    fileSize: number;
    topTypes: Record<ObservationType, number>;
}

/**
 * Memvid Mind - Core Engine
 *
 * The brain behind Claude's persistent memory.
 * Stores everything in ONE portable .memvid file.
 */

/**
 * Mind - Claude's portable memory engine
 *
 * @example
 * ```typescript
 * const mind = await Mind.open();
 * await mind.remember({
 *   type: "decision",
 *   summary: "Chose React over Vue for frontend",
 *   content: "Decision rationale: team familiarity, ecosystem..."
 * });
 *
 * const context = await mind.getContext("authentication");
 * ```
 */
declare class Mind {
    private memvid;
    private config;
    private sessionId;
    private initialized;
    private resolvedMemoryPath;
    private constructor();
    /**
     * Open or create a Mind instance
     */
    static open(configOverrides?: Partial<MindConfig>): Promise<Mind>;
    private withLock;
    /**
     * Remember an observation
     */
    remember(input: {
        type: ObservationType;
        summary: string;
        content: string;
        tool?: string;
        metadata?: Record<string, unknown>;
    }): Promise<string>;
    /**
     * Search memories by query
     *
     * Uses hybrid search (auto) by default for better conceptual matching.
     * Adaptive retrieval automatically determines optimal result count.
     *
     * @param query - Search query string
     * @param options - Search options (mode, adaptive, etc.)
     */
    search(query: string, options?: SearchOptions): Promise<MemorySearchResult[]>;
    private searchUnlocked;
    /**
     * Ask the memory a question
     *
     * Uses hybrid search (auto) by default for better semantic understanding.
     * Can include grounding information to detect potential hallucinations.
     *
     * @param question - Question to ask
     * @param options - Ask options (mode, grounding, etc.)
     */
    ask(question: string, options?: AskOptions): Promise<AskResult>;
    /**
     * Ask the memory a question (simplified API, returns string only)
     *
     * @deprecated Use ask() with options for full functionality
     */
    askSimple(question: string): Promise<string>;
    /**
     * Get context for session start
     *
     * Uses adaptive retrieval when a query is provided to get
     * right-sized relevant context without noise.
     *
     * @param query - Optional query to find relevant memories
     * @param options - Search options for relevant memory lookup
     */
    getContext(query?: string, options?: SearchOptions): Promise<InjectedContext>;
    /**
     * Save a session summary
     */
    saveSessionSummary(summary: {
        keyDecisions: string[];
        filesModified: string[];
        summary: string;
    }): Promise<string>;
    /**
     * Get memory statistics
     */
    stats(): Promise<MindStats>;
    /**
     * Get the session ID
     */
    getSessionId(): string;
    /**
     * Get the memory file path
     */
    getMemoryPath(): string;
    /**
     * Check if initialized
     */
    isInitialized(): boolean;
}
/**
 * Get or create the Mind singleton
 */
declare function getMind(config?: Partial<MindConfig>): Promise<Mind>;
/**
 * Reset the Mind singleton (for testing)
 */
declare function resetMind(): void;

/**
 * Memvid Mind - Utility Helpers
 */
/**
 * Generate a unique ID
 */
declare function generateId(): string;
/**
 * Estimate token count for text (rough approximation)
 * ~4 characters per token for English text
 */
declare function estimateTokens(text: string): number;
/**
 * Truncate text to fit within token limit
 */
declare function truncateToTokens(text: string, maxTokens: number): string;
/**
 * Format timestamp to human-readable string
 */
declare function formatTimestamp(ts: number): string;
/**
 * Parse JSON safely
 */
declare function safeJsonParse<T>(text: string, fallback: T): T;
/**
 * Read all stdin as string
 */
declare function readStdin(): Promise<string>;
/**
 * Write JSON to stdout and exit immediately
 * (Prevents SDK background tasks from blocking process exit)
 */
declare function writeOutput(output: unknown): never;
/**
 * Log debug message to stderr
 */
declare function debug(message: string): void;
/**
 * Extract key information from tool output
 */
declare function extractKeyInfo(toolName: string, output: string): string;
/**
 * Classify observation type from tool and output
 */
declare function classifyObservationType(toolName: string, output: string): "discovery" | "decision" | "problem" | "solution" | "pattern" | "warning" | "success" | "refactor" | "bugfix" | "feature";

export { type AdaptiveStrategy, type AskOptions, type AskResult, DEFAULT_CONFIG, type GroundingInfo, type HookInput, type HookOutput, type InjectedContext, type MemorySearchResult, Mind, type MindConfig, type MindStats, type Observation, type ObservationMetadata, type ObservationType, type SearchMode, type SearchOptions, type SessionSummary, classifyObservationType, debug, estimateTokens, extractKeyInfo, formatTimestamp, generateId, getMind, readStdin, resetMind, safeJsonParse, truncateToTokens, writeOutput };
