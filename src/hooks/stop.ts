#!/usr/bin/env node
/**
 * Memvid Mind - Stop Hook
 *
 * AUTO SESSION SUMMARY
 * Runs when Claude session ends.
 * Generates an intelligent session summary for future reference.
 *
 * WORKAROUND: Since PostToolUse doesn't fire for Edit operations (Claude Code bug),
 * we capture git diff at session end to record all file modifications.
 */

import { getMind } from "../core/mind.js";
import { readStdin, writeOutput, debug } from "../utils/helpers.js";
import type { HookInput, HookOutput } from "../types.js";
import { readFile, access } from "node:fs/promises";
import { constants } from "node:fs";
import { execSync } from "node:child_process";

// Minimum observations to generate a session summary
const MIN_OBSERVATIONS_FOR_SUMMARY = 3;

/**
 * Capture file modifications at session end
 * 
 * Only captures files ACTUALLY modified during this session (last 5 minutes).
 * Does NOT capture pre-existing uncommitted git changes.
 */
async function captureFileChanges(mind: Awaited<ReturnType<typeof getMind>>) {
  try {
    // Get the working directory from the mind's memory path
    const memoryPath = mind.getMemoryPath();
    const workDir = memoryPath.replace(/\/\.claude\/.*$/, "");

    const recentlyModifiedFiles: string[] = [];

    // Only find files modified in the last 5 minutes (likely from this session)
    // This avoids capturing pre-existing uncommitted changes
    try {
      const recentFiles = execSync(
        `find . -maxdepth 5 -type f \\( -name "*.ts" -o -name "*.tsx" -o -name "*.js" -o -name "*.jsx" -o -name "*.md" -o -name "*.json" -o -name "*.py" -o -name "*.rs" -o -name "*.css" -o -name "*.html" \\) -mmin -5 ! -path "*/node_modules/*" ! -path "*/.git/*" ! -path "*/dist/*" ! -path "*/build/*" ! -path "*/.next/*" ! -path "*/target/*" ! -path "*/.claude/*" 2>/dev/null | head -20`,
        {
          cwd: workDir,
          encoding: "utf-8",
          timeout: 5000,
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      ).trim();

      const recentFilesList = recentFiles.split("\n").filter(Boolean).map(f => f.replace(/^\.\//, ""));
      recentlyModifiedFiles.push(...recentFilesList);
    } catch {
      // find command failed, continue
    }

    // If no recent file modifications, don't create a misleading entry
    if (recentlyModifiedFiles.length === 0) {
      debug("No recent file modifications detected in this session");
      return;
    }

    debug(`Capturing ${recentlyModifiedFiles.length} recently modified files`);

    // Build content summary - be clear these are actual modifications
    const contentParts = [`## Files Actually Modified This Session (last 5 min)\n\n${recentlyModifiedFiles.map(f => `- ✏️ ${f}`).join("\n")}`];

    // Store the changes as a memory
    await mind.remember({
      type: "refactor",
      summary: `✏️ Session: ${recentlyModifiedFiles.length} file(s) modified`,
      content: contentParts.join("\n"),
      tool: "SessionFileChanges",
      metadata: {
        files: recentlyModifiedFiles,
        fileCount: recentlyModifiedFiles.length,
        captureMethod: "recent-mtime",
      },
    });

    // Also store individual entries for important file types (README, config, etc.)
    for (const file of recentlyModifiedFiles) {
      const fileName = file.split("/").pop() || file;
      const isImportant = /^(README|CHANGELOG|package\.json|Cargo\.toml|\.env)/i.test(fileName);

      if (isImportant) {
        await mind.remember({
          type: "refactor",
          summary: `✏️ Modified ${fileName}`,
          content: `File edited: ${file}\nThis file was actually modified during the session.`,
          tool: "FileEdit",
          metadata: {
            files: [file],
            fileName,
          },
        });
        debug(`Stored individual edit: ${fileName}`);
      }
    }

    debug(`Stored file changes: ${recentlyModifiedFiles.length} files`);
  } catch (error) {
    debug(`Failed to capture file changes: ${error}`);
  }
}

async function main() {
  try {
    // Read hook input from stdin
    const input = await readStdin();
    const hookInput: HookInput = JSON.parse(input);

    // Support both Claude Code (session_id) and Cursor (conversation_id)
    const sessionId = hookInput.session_id || hookInput.conversation_id;
    debug(`Session stopping: ${sessionId}`);

    // Set project directory for getMind() - support both Claude Code and Cursor formats
    const projectDir = hookInput.cwd 
      || (hookInput.workspace_roots && hookInput.workspace_roots[0]);
    
    debug(`Resolved projectDir: ${projectDir}`);
    debug(`Current CLAUDE_PROJECT_DIR: ${process.env.CLAUDE_PROJECT_DIR}`);
    debug(`workspace_roots: ${JSON.stringify(hookInput.workspace_roots)}`);
    
    if (projectDir) {
      process.env.CLAUDE_PROJECT_DIR = projectDir;
      debug(`Set CLAUDE_PROJECT_DIR to: ${projectDir}`);
    }

    // Initialize mind
    const mind = await getMind();
    const stats = await mind.stats();

    // WORKAROUND: Capture file changes since PostToolUse doesn't fire for Edit
    await captureFileChanges(mind);

    // Try to read the transcript for richer summary
    let transcriptContent = "";
    if (hookInput.transcript_path) {
      try {
        await access(hookInput.transcript_path, constants.R_OK);
        transcriptContent = await readFile(hookInput.transcript_path, "utf-8");
      } catch {
        // Transcript not available, that's ok
      }
    }

    // Get recent observations from this session
    const context = await mind.getContext();
    const sessionObservations = context.recentObservations.filter(
      (obs) => obs.metadata?.sessionId === mind.getSessionId()
    );

    // Generate session summary if we have enough observations
    if (sessionObservations.length >= MIN_OBSERVATIONS_FOR_SUMMARY) {
      const summary = generateSessionSummary(
        sessionObservations,
        transcriptContent
      );

      // Save the session summary
      await mind.saveSessionSummary(summary);

      debug(
        `Session summary saved: ${summary.keyDecisions.length} decisions, ${summary.filesModified.length} files`
      );
    }

    debug(
      `Session complete. Total memories: ${stats.totalObservations}, File: ${mind.getMemoryPath()}`
    );

    // Continue without blocking
    const output: HookOutput = {
      continue: true,
    };

    writeOutput(output);
  } catch (error) {
    debug(`Error: ${error}`);
    // Don't block on errors
    writeOutput({ continue: true });
  }
}

/**
 * Generate a session summary from observations
 */
function generateSessionSummary(
  observations: Array<{
    type: string;
    summary: string;
    content: string;
    metadata?: { files?: string[]; sessionId?: string; [key: string]: unknown };
  }>,
  transcript: string
): {
  keyDecisions: string[];
  filesModified: string[];
  summary: string;
} {
  // Extract key decisions
  const keyDecisions: string[] = [];
  const filesModified = new Set<string>();

  for (const obs of observations) {
    // Track decisions
    if (
      obs.type === "decision" ||
      obs.summary.toLowerCase().includes("chose") ||
      obs.summary.toLowerCase().includes("decided")
    ) {
      keyDecisions.push(obs.summary);
    }

    // Track files from metadata
    const files = obs.metadata?.files as string[] | undefined;
    if (files) {
      files.forEach((f) => filesModified.add(f));
    }
  }

  // Extract file paths from transcript if available
  if (transcript) {
    const filePatterns = [
      /(?:Read|Edit|Write)[^"]*"([^"]+)"/g,
      /file_path["\s:]+([^\s"]+)/g,
    ];

    for (const pattern of filePatterns) {
      let match;
      while ((match = pattern.exec(transcript)) !== null) {
        const path = match[1];
        if (path && !path.includes("node_modules") && !path.startsWith(".")) {
          filesModified.add(path);
        }
      }
    }
  }

  // Generate summary based on observation types
  const typeCounts: Record<string, number> = {};
  for (const obs of observations) {
    typeCounts[obs.type] = (typeCounts[obs.type] || 0) + 1;
  }

  const summaryParts: string[] = [];

  if (typeCounts.feature) {
    summaryParts.push(`Added ${typeCounts.feature} feature(s)`);
  }
  if (typeCounts.bugfix) {
    summaryParts.push(`Fixed ${typeCounts.bugfix} bug(s)`);
  }
  if (typeCounts.refactor) {
    summaryParts.push(`Refactored ${typeCounts.refactor} item(s)`);
  }
  if (typeCounts.discovery) {
    summaryParts.push(`Made ${typeCounts.discovery} discovery(ies)`);
  }
  if (typeCounts.problem) {
    summaryParts.push(`Encountered ${typeCounts.problem} problem(s)`);
  }
  if (typeCounts.solution) {
    summaryParts.push(`Found ${typeCounts.solution} solution(s)`);
  }

  const summary =
    summaryParts.length > 0
      ? summaryParts.join(". ") + "."
      : `Session with ${observations.length} observations.`;

  return {
    keyDecisions: keyDecisions.slice(0, 10),
    filesModified: Array.from(filesModified).slice(0, 20),
    summary,
  };
}

main();
