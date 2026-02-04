#!/usr/bin/env node
/**
 * Memvid Mind - After Agent Response Hook
 *
 * Captures the AI's response after it completes.
 * This enables the memory system to track what solutions/answers were provided.
 */

import { getMind } from "../core/mind.js";
import { readStdin, writeOutput, debug } from "../utils/helpers.js";
import type { HookInput } from "../types.js";

// Extended hook input for afterAgentResponse
interface ResponseHookInput extends HookInput {
  text?: string;
}

// Maximum length for stored response
const MAX_RESPONSE_LENGTH = 1500;

// Minimum response length to capture (skip very short acknowledgments)
const MIN_RESPONSE_LENGTH = 50;

async function main() {
  try {
    const input = await readStdin();
    const hookInput: ResponseHookInput = JSON.parse(input);

    const responseText = hookInput.text;
    
    if (!responseText || responseText.trim().length < MIN_RESPONSE_LENGTH) {
      // Skip very short responses
      writeOutput({ continue: true });
      return;
    }

    debug(`Capturing agent response: ${responseText.substring(0, 50)}...`);

    // Set project directory for getMind()
    const projectDir = hookInput.cwd 
      || (hookInput.workspace_roots && hookInput.workspace_roots[0]);
    if (projectDir) {
      process.env.CLAUDE_PROJECT_DIR = projectDir;
    }

    // Initialize mind
    const mind = await getMind();

    // Truncate long responses
    const truncatedResponse = responseText.length > MAX_RESPONSE_LENGTH 
      ? responseText.substring(0, MAX_RESPONSE_LENGTH) + "\n... (truncated)" 
      : responseText;

    // Generate a summary from the first meaningful line
    const firstLine = responseText.split("\n").find(l => l.trim().length > 20) || responseText.substring(0, 60);
    const summary = firstLine.length > 80 ? firstLine.substring(0, 80) + "..." : firstLine;

    // Classify the response type
    const responseType = classifyResponse(responseText);

    // Store the agent's response
    await mind.remember({
      type: responseType,
      summary: `🤖 AI: ${summary}`,
      content: `**AI Response:**\n${truncatedResponse}`,
      tool: "AgentResponse",
      metadata: {
        responseLength: responseText.length,
        responseType,
      },
    });

    debug(`Stored agent response (${responseType})`);

    writeOutput({ continue: true });
  } catch (error) {
    debug(`Error: ${error}`);
    writeOutput({ continue: true });
  }
}

/**
 * Classify the type of response
 */
function classifyResponse(text: string): "solution" | "discovery" | "decision" | "warning" | "success" {
  const lower = text.toLowerCase();
  
  if (lower.includes("error") || lower.includes("warning") || lower.includes("issue") || lower.includes("problem")) {
    return "warning";
  }
  if (lower.includes("success") || lower.includes("completed") || lower.includes("done") || lower.includes("fixed")) {
    return "success";
  }
  if (lower.includes("recommend") || lower.includes("suggest") || lower.includes("should") || lower.includes("better to")) {
    return "decision";
  }
  if (lower.includes("here's how") || lower.includes("solution") || lower.includes("fix") || lower.includes("to resolve")) {
    return "solution";
  }
  
  return "discovery";
}

main();
