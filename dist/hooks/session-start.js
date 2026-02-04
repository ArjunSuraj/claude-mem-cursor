#!/usr/bin/env node
import { existsSync, statSync, readdirSync, unlinkSync } from 'fs';
import { basename, resolve, dirname } from 'path';
import { mkdir, open } from 'fs/promises';
import { randomBytes } from 'crypto';
import lockfile from 'proper-lockfile';

// src/types.ts
var DEFAULT_CONFIG = {
  memoryPath: ".claude/mind.mv2",
  maxContextObservations: 20,
  maxContextTokens: 2e3,
  autoCompress: true,
  minConfidence: 0.6,
  debug: false,
  // Search defaults - use hybrid mode with adaptive retrieval
  defaultSearchMode: "auto",
  defaultAdaptive: true,
  defaultMinRelevancy: 0.5,
  defaultAdaptiveStrategy: "combined"
};
function generateId() {
  return randomBytes(8).toString("hex");
}
function estimateTokens(text) {
  return Math.ceil(text.length / 4);
}
async function readStdin() {
  const chunks = [];
  return new Promise((resolve3, reject) => {
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve3(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });
}
function writeOutput(output) {
  console.log(JSON.stringify(output));
  process.exit(0);
}
function debug(message) {
  if (process.env.MEMVID_MIND_DEBUG === "1") {
    console.error(`[memvid-mind] ${message}`);
  }
}
var LOCK_OPTIONS = {
  stale: 3e4,
  retries: {
    retries: 1e3,
    minTimeout: 5,
    maxTimeout: 50
  }
};
async function withMemvidLock(lockPath, fn) {
  await mkdir(dirname(lockPath), { recursive: true });
  const handle = await open(lockPath, "a");
  await handle.close();
  const release = await lockfile.lock(lockPath, LOCK_OPTIONS);
  try {
    return await fn();
  } finally {
    await release();
  }
}

// src/core/mind.ts
function pruneBackups(memoryPath, keepCount) {
  try {
    const dir = dirname(memoryPath);
    const baseName = memoryPath.split("/").pop() || "mind.mv2";
    const backupPattern = new RegExp(`^${baseName.replace(".", "\\.")}\\.backup-\\d+$`);
    const files = readdirSync(dir);
    const backups = files.filter((f) => backupPattern.test(f)).map((f) => ({
      name: f,
      path: resolve(dir, f),
      time: parseInt(f.split("-").pop() || "0", 10)
    })).sort((a, b) => b.time - a.time);
    for (let i = keepCount; i < backups.length; i++) {
      try {
        unlinkSync(backups[i].path);
        console.error(`[memvid-mind] Pruned old backup: ${backups[i].name}`);
      } catch {
      }
    }
  } catch {
  }
}
var sdkLoaded = false;
var use;
var create;
async function loadSDK() {
  if (sdkLoaded) return;
  const sdk = await import('@memvid/sdk');
  use = sdk.use;
  create = sdk.create;
  sdkLoaded = true;
}
var Mind = class _Mind {
  memvid;
  config;
  sessionId;
  initialized = false;
  resolvedMemoryPath;
  constructor(memvid, config, resolvedMemoryPath) {
    this.memvid = memvid;
    this.config = config;
    this.sessionId = generateId();
    this.resolvedMemoryPath = resolvedMemoryPath;
  }
  /**
   * Open or create a Mind instance
   */
  static async open(configOverrides = {}) {
    await loadSDK();
    const config = { ...DEFAULT_CONFIG, ...configOverrides };
    const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
    const memoryPath = resolve(projectDir, config.memoryPath);
    const memoryDir = dirname(memoryPath);
    await mkdir(memoryDir, { recursive: true });
    let memvid;
    const MAX_FILE_SIZE_MB = 100;
    const lockPath = `${memoryPath}.lock`;
    await withMemvidLock(lockPath, async () => {
      if (!existsSync(memoryPath)) {
        memvid = await create(memoryPath, "basic");
        return;
      }
      const { statSync: statSync2, renameSync, unlinkSync: unlinkSync2 } = await import('fs');
      const fileSize = statSync2(memoryPath).size;
      const fileSizeMB = fileSize / (1024 * 1024);
      if (fileSizeMB > MAX_FILE_SIZE_MB) {
        console.error(`[memvid-mind] Memory file too large (${fileSizeMB.toFixed(1)}MB), likely corrupted. Creating fresh memory...`);
        const backupPath = `${memoryPath}.backup-${Date.now()}`;
        try {
          renameSync(memoryPath, backupPath);
        } catch {
        }
        memvid = await create(memoryPath, "basic");
        return;
      }
      try {
        memvid = await use("basic", memoryPath);
      } catch (openError) {
        const errorMessage = openError instanceof Error ? openError.message : String(openError);
        if (errorMessage.includes("Deserialization") || errorMessage.includes("UnexpectedVariant") || errorMessage.includes("Invalid") || errorMessage.includes("corrupt") || errorMessage.includes("validation failed") || errorMessage.includes("unable to recover") || errorMessage.includes("table of contents")) {
          console.error("[memvid-mind] Memory file corrupted, creating fresh memory...");
          const backupPath = `${memoryPath}.backup-${Date.now()}`;
          try {
            renameSync(memoryPath, backupPath);
          } catch {
            try {
              unlinkSync2(memoryPath);
            } catch {
            }
          }
          memvid = await create(memoryPath, "basic");
          return;
        }
        throw openError;
      }
    });
    const mind = new _Mind(memvid, config, memoryPath);
    mind.initialized = true;
    pruneBackups(memoryPath, 3);
    if (config.debug) {
      console.error(`[memvid-mind] Opened: ${memoryPath}`);
    }
    return mind;
  }
  async withLock(fn) {
    const memoryPath = this.getMemoryPath();
    const lockPath = `${memoryPath}.lock`;
    return withMemvidLock(lockPath, fn);
  }
  /**
   * Remember an observation
   */
  async remember(input) {
    const observation = {
      id: generateId(),
      timestamp: Date.now(),
      type: input.type,
      tool: input.tool,
      summary: input.summary,
      content: input.content,
      metadata: {
        ...input.metadata,
        sessionId: this.sessionId
      }
    };
    const frameId = await this.withLock(async () => {
      return this.memvid.put({
        title: `[${observation.type}] ${observation.summary}`,
        label: observation.type,
        text: observation.content,
        metadata: {
          observationId: observation.id,
          timestamp: observation.timestamp,
          tool: observation.tool,
          sessionId: this.sessionId,
          ...observation.metadata
        },
        tags: [observation.type, observation.tool].filter(Boolean)
      });
    });
    if (this.config.debug) {
      console.error(`[memvid-mind] Remembered: ${observation.summary}`);
    }
    return frameId;
  }
  /**
   * Search memories by query
   * 
   * Uses hybrid search (auto) by default for better conceptual matching.
   * Adaptive retrieval automatically determines optimal result count.
   * 
   * @param query - Search query string
   * @param options - Search options (mode, adaptive, etc.)
   */
  async search(query, options = {}) {
    return this.withLock(async () => {
      return this.searchUnlocked(query, options);
    });
  }
  async searchUnlocked(query, options = {}) {
    const searchOptions = {
      limit: options.limit ?? 10,
      mode: options.mode ?? this.config.defaultSearchMode,
      adaptive: options.adaptive ?? this.config.defaultAdaptive,
      minRelevancy: options.minRelevancy ?? this.config.defaultMinRelevancy,
      maxK: options.maxK ?? 25,
      adaptiveStrategy: options.adaptiveStrategy ?? this.config.defaultAdaptiveStrategy
    };
    const sdkOptions = {
      k: searchOptions.limit,
      mode: searchOptions.mode
    };
    if (searchOptions.adaptive) {
      sdkOptions.adaptive = true;
      sdkOptions.minRelevancy = searchOptions.minRelevancy;
      sdkOptions.maxK = searchOptions.maxK;
      sdkOptions.adaptiveStrategy = searchOptions.adaptiveStrategy;
    }
    if (this.config.debug) {
      console.error(`[memvid-mind] Search: "${query}" with options:`, sdkOptions);
    }
    const results = await this.memvid.find(query, sdkOptions);
    const frames = results.hits || results.frames || [];
    return frames.map((frame) => ({
      observation: {
        id: frame.metadata?.observationId || frame.frame_id,
        timestamp: frame.metadata?.timestamp || 0,
        type: frame.label,
        tool: frame.metadata?.tool,
        summary: frame.title?.replace(/^\[.*?\]\s*/, "") || "",
        content: frame.text || "",
        metadata: frame.metadata
      },
      score: frame.score || 0,
      snippet: frame.snippet || frame.text?.slice(0, 200) || ""
    }));
  }
  /**
   * Ask the memory a question
   * 
   * Uses hybrid search (auto) by default for better semantic understanding.
   * Can include grounding information to detect potential hallucinations.
   * 
   * @param question - Question to ask
   * @param options - Ask options (mode, grounding, etc.)
   */
  async ask(question, options = {}) {
    return this.withLock(async () => {
      const askOptions = {
        limit: options.limit ?? 5,
        mode: options.mode ?? this.config.defaultSearchMode,
        adaptive: options.adaptive ?? this.config.defaultAdaptive,
        minRelevancy: options.minRelevancy ?? this.config.defaultMinRelevancy,
        maxK: options.maxK ?? 15,
        adaptiveStrategy: options.adaptiveStrategy ?? this.config.defaultAdaptiveStrategy,
        includeGrounding: options.includeGrounding ?? false
      };
      const sdkOptions = {
        k: askOptions.limit,
        mode: askOptions.mode
      };
      if (askOptions.adaptive) {
        sdkOptions.adaptive = true;
        sdkOptions.minRelevancy = askOptions.minRelevancy;
        sdkOptions.maxK = askOptions.maxK;
        sdkOptions.adaptiveStrategy = askOptions.adaptiveStrategy;
      }
      if (this.config.debug) {
        console.error(`[memvid-mind] Ask: "${question}" with options:`, sdkOptions);
      }
      const result = await this.memvid.ask(question, sdkOptions);
      const askResult = {
        answer: result.answer || "No relevant memories found."
      };
      if (askOptions.includeGrounding && result.grounding) {
        askResult.grounding = {
          score: result.grounding.score ?? 0,
          label: result.grounding.label ?? "LOW",
          sentenceCount: result.grounding.sentence_count ?? 0,
          groundedSentences: result.grounding.grounded_sentences ?? 0,
          hasWarning: result.grounding.has_warning ?? false,
          warningReason: result.grounding.warning_reason
        };
      }
      if (result.hits) {
        askResult.sources = result.hits.map((hit) => ({
          observation: {
            id: hit.metadata?.observationId || hit.frame_id,
            timestamp: hit.metadata?.timestamp || 0,
            type: hit.label,
            tool: hit.metadata?.tool,
            summary: hit.title?.replace(/^\[.*?\]\s*/, "") || "",
            content: hit.text || "",
            metadata: hit.metadata
          },
          score: hit.score || 0,
          snippet: hit.snippet || hit.text?.slice(0, 200) || ""
        }));
      }
      return askResult;
    });
  }
  /**
   * Ask the memory a question (simplified API, returns string only)
   * 
   * @deprecated Use ask() with options for full functionality
   */
  async askSimple(question) {
    const result = await this.ask(question);
    return result.answer;
  }
  /**
   * Get context for session start
   * 
   * Uses adaptive retrieval when a query is provided to get
   * right-sized relevant context without noise.
   * 
   * @param query - Optional query to find relevant memories
   * @param options - Search options for relevant memory lookup
   */
  async getContext(query, options = {}) {
    return this.withLock(async () => {
      const timeline = await this.memvid.timeline({
        limit: this.config.maxContextObservations,
        reverse: true
      });
      const frames = Array.isArray(timeline) ? timeline : timeline.frames || [];
      const recentObservations = frames.map(
        (frame) => {
          let ts = frame.metadata?.timestamp || frame.timestamp || 0;
          if (ts > 0 && ts < 4102444800) {
            ts = ts * 1e3;
          }
          return {
            id: frame.metadata?.observationId || frame.frame_id,
            timestamp: ts,
            type: frame.label || frame.metadata?.type || "observation",
            tool: frame.metadata?.tool,
            summary: frame.title?.replace(/^\[.*?\]\s*/, "") || frame.preview?.slice(0, 100) || "",
            content: frame.text || frame.preview || "",
            metadata: frame.metadata
          };
        }
      );
      let relevantMemories = [];
      if (query) {
        const contextSearchOptions = {
          limit: options.limit ?? 10,
          mode: options.mode ?? this.config.defaultSearchMode,
          adaptive: options.adaptive ?? this.config.defaultAdaptive,
          // Use higher relevancy threshold for context injection
          minRelevancy: options.minRelevancy ?? 0.6,
          maxK: options.maxK ?? 15,
          // Use cliff strategy for context - better at finding topic clusters
          adaptiveStrategy: options.adaptiveStrategy ?? "cliff"
        };
        const searchResults = await this.searchUnlocked(query, contextSearchOptions);
        relevantMemories = searchResults.map((r) => r.observation);
      }
      let tokenCount = 0;
      for (const obs of recentObservations) {
        const text = `[${obs.type}] ${obs.summary}`;
        const tokens = estimateTokens(text);
        if (tokenCount + tokens > this.config.maxContextTokens) break;
        tokenCount += tokens;
      }
      return {
        recentObservations,
        relevantMemories,
        sessionSummaries: [],
        // TODO: Implement session summaries
        tokenCount
      };
    });
  }
  /**
   * Save a session summary
   */
  async saveSessionSummary(summary) {
    const sessionSummary = {
      id: this.sessionId,
      startTime: Date.now() - 36e5,
      // Approximate
      endTime: Date.now(),
      observationCount: 0,
      // TODO: Track this
      keyDecisions: summary.keyDecisions,
      filesModified: summary.filesModified,
      summary: summary.summary
    };
    return this.withLock(async () => {
      return this.memvid.put({
        title: `Session Summary: ${(/* @__PURE__ */ new Date()).toISOString().split("T")[0]}`,
        label: "session",
        text: JSON.stringify(sessionSummary, null, 2),
        metadata: sessionSummary,
        tags: ["session", "summary"]
      });
    });
  }
  /**
   * Get memory statistics
   */
  async stats() {
    return this.withLock(async () => {
      const stats = await this.memvid.stats();
      const timeline = await this.memvid.timeline({ limit: 1, reverse: false });
      const recentTimeline = await this.memvid.timeline({ limit: 1, reverse: true });
      const oldestFrames = Array.isArray(timeline) ? timeline : timeline.frames || [];
      const newestFrames = Array.isArray(recentTimeline) ? recentTimeline : recentTimeline.frames || [];
      return {
        totalObservations: stats.frame_count || 0,
        totalSessions: 0,
        // TODO: Count unique sessions
        oldestMemory: oldestFrames[0]?.metadata?.timestamp || oldestFrames[0]?.timestamp || 0,
        newestMemory: newestFrames[0]?.metadata?.timestamp || newestFrames[0]?.timestamp || 0,
        fileSize: stats.size_bytes || 0,
        topTypes: {}
        // TODO: Aggregate
      };
    });
  }
  /**
   * Get the session ID
   */
  getSessionId() {
    return this.sessionId;
  }
  /**
   * Get the memory file path
   */
  getMemoryPath() {
    return this.resolvedMemoryPath;
  }
  /**
   * Check if initialized
   */
  isInitialized() {
    return this.initialized;
  }
};
var mindInstance = null;
async function getMind(config) {
  if (!mindInstance) {
    mindInstance = await Mind.open(config);
  }
  return mindInstance;
}
var MAX_RECENT_MEMORIES = 10;
async function main() {
  try {
    const input = await readStdin();
    const hookInput = JSON.parse(input);
    const sessionId = hookInput.session_id || hookInput.conversation_id;
    debug(`Session starting: ${sessionId}`);
    const projectDir = hookInput.cwd || hookInput.workspace_roots && hookInput.workspace_roots[0] || process.env.CLAUDE_PROJECT_DIR || process.cwd();
    if (projectDir) {
      process.env.CLAUDE_PROJECT_DIR = projectDir;
    }
    const projectName = basename(projectDir);
    const memoryPath = resolve(projectDir, ".claude/mind.mv2");
    const memoryExists = existsSync(memoryPath);
    const contextLines = [];
    if (memoryExists) {
      try {
        const stats = statSync(memoryPath);
        const fileSizeKB = Math.round(stats.size / 1024);
        contextLines.push("<memvid-mind-context>");
        contextLines.push("# \u{1F9E0} Claude Mind - Session Context");
        contextLines.push("");
        contextLines.push(`\u{1F4C1} Project: **${projectName}**`);
        contextLines.push(`\u{1F4BE} Memory: \`.claude/mind.mv2\` (${fileSizeKB} KB)`);
        contextLines.push("");
        try {
          const mind = await getMind();
          const context = await mind.getContext();
          if (context.recentObservations && context.recentObservations.length > 0) {
            const filesReviewed = [];
            const filesModified = [];
            const otherActivities = [];
            for (const obs of context.recentObservations.slice(0, MAX_RECENT_MEMORIES * 2)) {
              if (obs.summary.includes("\u{1F4D6} Reviewed") || obs.summary.startsWith("Read ")) {
                const match = obs.summary.match(/(?:📖 Reviewed|Read) ([^\s(]+)/);
                if (match) filesReviewed.push(match[1]);
              } else if (obs.summary.includes("\u270F\uFE0F") || obs.summary.includes("Modified") || obs.summary.includes("Created") || obs.summary.includes("Edited")) {
                const match = obs.summary.match(/(?:✏️ Modified|📝 Created|Modified|Edited|Created) ([^\s(]+)/);
                if (match) filesModified.push(match[1]);
              } else if (!obs.tool?.includes("FileChanges") && !obs.tool?.includes("SessionFileChanges")) {
                otherActivities.push(obs);
              }
            }
            contextLines.push("## Recent Session Activity");
            contextLines.push("");
            if (filesModified.length > 0) {
              const uniqueModified = [...new Set(filesModified)].slice(0, 10);
              contextLines.push("### \u270F\uFE0F Files Modified");
              contextLines.push(uniqueModified.map((f) => `- ${f}`).join("\n"));
              contextLines.push("");
            }
            if (filesReviewed.length > 0) {
              const uniqueReviewed = [...new Set(filesReviewed)].slice(0, 10);
              contextLines.push("### \u{1F4D6} Files Reviewed");
              contextLines.push(uniqueReviewed.map((f) => `- ${f}`).join("\n"));
              contextLines.push("");
            }
            if (otherActivities.length > 0) {
              contextLines.push("### Other Activities");
              for (const obs of otherActivities.slice(0, 5)) {
                const date = new Date(obs.timestamp).toLocaleString();
                contextLines.push(`- **${obs.summary}** (${date})`);
              }
              contextLines.push("");
            }
          }
          if (context.sessionSummaries && context.sessionSummaries.length > 0) {
            contextLines.push("## Previous Sessions");
            contextLines.push("");
            for (const session of context.sessionSummaries.slice(0, 3)) {
              const date = new Date(session.endTime).toLocaleString();
              contextLines.push(`**${date}**: ${session.summary}`);
              if (session.keyDecisions.length > 0) {
                contextLines.push(`- Key decisions: ${session.keyDecisions.slice(0, 3).join(", ")}`);
              }
              if (session.filesModified.length > 0) {
                contextLines.push(`- Files: ${session.filesModified.slice(0, 5).join(", ")}`);
              }
              contextLines.push("");
            }
          }
        } catch (memError) {
          debug(`Error loading memories: ${memError}`);
        }
        contextLines.push("---");
        contextLines.push("_Use past context to inform your responses. Memories are captured automatically._");
        contextLines.push("</memvid-mind-context>");
      } catch {
      }
    } else {
      contextLines.push("<memvid-mind-context>");
      contextLines.push("# \u{1F9E0} Claude Mind Ready");
      contextLines.push("");
      contextLines.push(`\u{1F4C1} Project: **${projectName}**`);
      contextLines.push("\u{1F4BE} Memory will be created at: `.claude/mind.mv2`");
      contextLines.push("");
      contextLines.push("_Your observations will be automatically captured._");
      contextLines.push("</memvid-mind-context>");
    }
    const output = {
      continue: true
    };
    if (contextLines.length > 0) {
      output.additional_context = contextLines.join("\n");
      output.hookSpecificOutput = {
        hookEventName: "SessionStart",
        additionalContext: contextLines.join("\n")
      };
    }
    writeOutput(output);
  } catch (error) {
    debug(`Error: ${error}`);
    writeOutput({ continue: true });
  }
}
main();
//# sourceMappingURL=session-start.js.map
//# sourceMappingURL=session-start.js.map