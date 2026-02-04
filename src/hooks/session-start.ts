#!/usr/bin/env node
/**
 * Memvid Mind - Session Start Hook
 *
 * Injects recent memories and session context at the start of each conversation.
 * This helps the agent remember past sessions and decisions.
 */

import { getMind } from "../core/mind.js";
import { readStdin, writeOutput, debug } from "../utils/helpers.js";
import type { HookInput } from "../types.js";
import { existsSync, statSync } from "node:fs";
import { resolve, basename } from "node:path";

// Maximum recent memories to inject
const MAX_RECENT_MEMORIES = 10;

async function main() {
  try {
    // Read hook input from stdin
    const input = await readStdin();
    const hookInput: HookInput = JSON.parse(input);

    // Support both Claude Code (session_id, cwd) and Cursor (conversation_id, workspace_roots)
    const sessionId = hookInput.session_id || hookInput.conversation_id;
    debug(`Session starting: ${sessionId}`);

    // Get project info - support both Claude Code and Cursor formats
    const projectDir = hookInput.cwd 
      || (hookInput.workspace_roots && hookInput.workspace_roots[0]) 
      || process.env.CLAUDE_PROJECT_DIR 
      || process.cwd();
    
    // Set CLAUDE_PROJECT_DIR for getMind()
    if (projectDir) {
      process.env.CLAUDE_PROJECT_DIR = projectDir;
    }
    
    const projectName = basename(projectDir);
    const memoryPath = resolve(projectDir, ".claude/mind.mv2");

    // Quick check if memory file exists
    const memoryExists = existsSync(memoryPath);

    // Build context
    const contextLines: string[] = [];

    if (memoryExists) {
      try {
        const stats = statSync(memoryPath);
        const fileSizeKB = Math.round(stats.size / 1024);

        contextLines.push("<memvid-mind-context>");
        contextLines.push("# 🧠 Claude Mind - Session Context");
        contextLines.push("");
        contextLines.push(`📁 Project: **${projectName}**`);
        contextLines.push(`💾 Memory: \`.claude/mind.mv2\` (${fileSizeKB} KB)`);
        contextLines.push("");
        
        // Load recent memories
        try {
          const mind = await getMind();
          const context = await mind.getContext();
          
          if (context.recentObservations && context.recentObservations.length > 0) {
            // Categorize observations
            const filesReviewed: string[] = [];
            const filesModified: string[] = [];
            const otherActivities: typeof context.recentObservations = [];
            
            for (const obs of context.recentObservations.slice(0, MAX_RECENT_MEMORIES * 2)) {
              // Check if it's a file read
              if (obs.summary.includes("📖 Reviewed") || obs.summary.startsWith("Read ")) {
                const match = obs.summary.match(/(?:📖 Reviewed|Read) ([^\s(]+)/);
                if (match) filesReviewed.push(match[1]);
              }
              // Check if it's a file modification
              else if (obs.summary.includes("✏️") || obs.summary.includes("Modified") || obs.summary.includes("Created") || obs.summary.includes("Edited")) {
                const match = obs.summary.match(/(?:✏️ Modified|📝 Created|Modified|Edited|Created) ([^\s(]+)/);
                if (match) filesModified.push(match[1]);
              }
              // Other activities
              else if (!obs.tool?.includes("FileChanges") && !obs.tool?.includes("SessionFileChanges")) {
                otherActivities.push(obs);
              }
            }
            
            contextLines.push("## Recent Session Activity");
            contextLines.push("");
            
            // Show files actually modified (edits)
            if (filesModified.length > 0) {
              const uniqueModified = [...new Set(filesModified)].slice(0, 10);
              contextLines.push("### ✏️ Files Modified");
              contextLines.push(uniqueModified.map(f => `- ${f}`).join("\n"));
              contextLines.push("");
            }
            
            // Show files reviewed (reads) - less prominent
            if (filesReviewed.length > 0) {
              const uniqueReviewed = [...new Set(filesReviewed)].slice(0, 10);
              contextLines.push("### 📖 Files Reviewed");
              contextLines.push(uniqueReviewed.map(f => `- ${f}`).join("\n"));
              contextLines.push("");
            }
            
            // Show other activities with full details
            if (otherActivities.length > 0) {
              contextLines.push("### Other Activities");
              for (const obs of otherActivities.slice(0, 5)) {
                const date = new Date(obs.timestamp).toLocaleString();
                contextLines.push(`- **${obs.summary}** (${date})`);
              }
              contextLines.push("");
            }
          }
          
          // Add session summaries if available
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
          // Continue without memories
        }
        
        contextLines.push("---");
        contextLines.push("_Use past context to inform your responses. Memories are captured automatically._");
        contextLines.push("</memvid-mind-context>");
      } catch {
        // Ignore stat errors
      }
    } else {
      // First time - memory will be created on first observation
      contextLines.push("<memvid-mind-context>");
      contextLines.push("# 🧠 Claude Mind Ready");
      contextLines.push("");
      contextLines.push(`📁 Project: **${projectName}**`);
      contextLines.push("💾 Memory will be created at: `.claude/mind.mv2`");
      contextLines.push("");
      contextLines.push("_Your observations will be automatically captured._");
      contextLines.push("</memvid-mind-context>");
    }

    // SessionStart hooks - Cursor uses additional_context at top level (snake_case)
    const output: any = {
      continue: true,
    };

    if (contextLines.length > 0) {
      // Cursor format: additional_context at top level
      output.additional_context = contextLines.join("\n");
      
      // Also include for Claude Code compatibility
      output.hookSpecificOutput = {
        hookEventName: "SessionStart",
        additionalContext: contextLines.join("\n"),
      };
    }

    writeOutput(output);
  } catch (error) {
    debug(`Error: ${error}`);
    // Don't block on errors
    writeOutput({ continue: true });
  }
}

main();
