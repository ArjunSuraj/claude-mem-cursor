#!/usr/bin/env node
/**
 * Memvid Mind - Before Submit Prompt Hook
 *
 * Captures the user's prompt/question before it's sent to the AI.
 * This enables the memory system to understand what the user was asking about.
 */

import { getMind } from "../core/mind.js";
import { readStdin, writeOutput, debug } from "../utils/helpers.js";
import type { HookInput } from "../types.js";

// Extended hook input for beforeSubmitPrompt
interface PromptHookInput extends HookInput {
  prompt?: string;
  attachments?: Array<{ type: string; filePath: string }>;
}

// Maximum length for stored prompt
const MAX_PROMPT_LENGTH = 1000;

async function main() {
  try {
    const input = await readStdin();
    const hookInput: PromptHookInput = JSON.parse(input);

    const prompt = hookInput.prompt;
    
    if (!prompt || prompt.trim().length < 5) {
      // Skip very short or empty prompts
      writeOutput({ continue: true });
      return;
    }

    debug(`Capturing user prompt: ${prompt.substring(0, 50)}...`);

    // Set project directory for getMind()
    const projectDir = hookInput.cwd 
      || (hookInput.workspace_roots && hookInput.workspace_roots[0]);
    if (projectDir) {
      process.env.CLAUDE_PROJECT_DIR = projectDir;
    }

    // Initialize mind
    const mind = await getMind();

    // Truncate long prompts
    const truncatedPrompt = prompt.length > MAX_PROMPT_LENGTH 
      ? prompt.substring(0, MAX_PROMPT_LENGTH) + "..." 
      : prompt;

    // Extract key info from attachments
    const attachedFiles = hookInput.attachments
      ?.filter(a => a.type === "file")
      ?.map(a => a.filePath.split("/").pop())
      ?.slice(0, 5) || [];

    // Store the user's question
    await mind.remember({
      type: "discovery",
      summary: `💬 User asked: ${prompt.substring(0, 60)}${prompt.length > 60 ? "..." : ""}`,
      content: `**User Question/Request:**\n${truncatedPrompt}${attachedFiles.length > 0 ? `\n\n**Attached files:** ${attachedFiles.join(", ")}` : ""}`,
      tool: "UserPrompt",
      metadata: {
        promptLength: prompt.length,
        hasAttachments: attachedFiles.length > 0,
        attachedFiles,
      },
    });

    debug(`Stored user prompt`);

    // Continue - don't block
    writeOutput({ continue: true });
  } catch (error) {
    debug(`Error: ${error}`);
    writeOutput({ continue: true });
  }
}

main();
