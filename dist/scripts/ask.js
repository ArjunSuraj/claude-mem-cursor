#!/usr/bin/env node
import { existsSync, mkdirSync, renameSync, unlinkSync } from 'fs';
import { resolve, dirname } from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

async function createFreshMemory(memoryPath, create) {
  const memoryDir = dirname(memoryPath);
  mkdirSync(memoryDir, { recursive: true });
  await create(memoryPath, "basic");
}
function isCorruptedMemoryError(error) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  return errorMessage.includes("Deserialization") || errorMessage.includes("UnexpectedVariant") || errorMessage.includes("Invalid") || errorMessage.includes("corrupt") || errorMessage.includes("version mismatch") || errorMessage.includes("validation failed") || errorMessage.includes("unable to recover") || errorMessage.includes("table of contents");
}
async function handleCorruptedMemory(memoryPath, create) {
  console.log(
    "\u26A0\uFE0F  Memory file is corrupted or incompatible. Creating fresh memory..."
  );
  const backupPath = `${memoryPath}.backup-${Date.now()}`;
  try {
    renameSync(memoryPath, backupPath);
    console.log(`   Old file backed up to: ${backupPath}`);
  } catch {
    try {
      unlinkSync(memoryPath);
    } catch {
    }
  }
  await createFreshMemory(memoryPath, create);
}
async function openMemorySafely(memoryPath, use, create) {
  if (!existsSync(memoryPath)) {
    console.log("No memory file found. Creating new memory at:", memoryPath);
    await createFreshMemory(memoryPath, create);
    return { memvid: null, isNew: true };
  }
  try {
    const memvid = await use("basic", memoryPath);
    return { memvid, isNew: false };
  } catch (openError) {
    if (isCorruptedMemoryError(openError)) {
      await handleCorruptedMemory(memoryPath, create);
      return { memvid: null, isNew: true };
    }
    throw openError;
  }
}

// src/scripts/ask.ts
async function ensureDeps() {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const pluginRoot = resolve(__dirname, "../..");
  const sdkPath = resolve(pluginRoot, "node_modules/@memvid/sdk");
  if (!existsSync(sdkPath)) {
    console.log("Installing dependencies...");
    try {
      execSync("npm install --production --no-fund --no-audit", {
        cwd: pluginRoot,
        stdio: "inherit",
        timeout: 12e4
      });
    } catch {
      console.error("Failed to install dependencies. Please run: npm install");
      process.exit(1);
    }
  }
}
async function loadSDK() {
  await ensureDeps();
  return await import('@memvid/sdk');
}
function parseArgs(args) {
  const result = {
    question: "",
    mode: "auto",
    // Default to hybrid
    showGrounding: false,
    showSources: false,
    adaptive: true,
    // Default to adaptive
    limit: 5
  };
  const questionParts = [];
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg === "--mode" || arg === "-m") {
      const mode = args[++i];
      if (mode === "lex" || mode === "sem" || mode === "auto") {
        result.mode = mode;
      }
    } else if (arg === "--grounding") {
      result.showGrounding = true;
    } else if (arg === "--sources") {
      result.showSources = true;
    } else if (arg === "--adaptive") {
      result.adaptive = true;
    } else if (arg === "--no-adaptive") {
      result.adaptive = false;
    } else if (arg === "--limit" || arg === "-l") {
      result.limit = parseInt(args[++i] || "5", 10);
    } else if (!arg.startsWith("-")) {
      questionParts.push(arg);
    }
    i++;
  }
  result.question = questionParts.join(" ");
  return result;
}
async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.question) {
    console.error("Usage: ask.js <question> [options]");
    console.error("\nOptions:");
    console.error("  --mode, -m      Search mode: lex, sem, auto (default: auto)");
    console.error("  --grounding     Show grounding info (hallucination detection)");
    console.error("  --sources       Show source memories used for the answer");
    console.error("  --adaptive      Enable adaptive retrieval (default: true)");
    console.error("  --no-adaptive   Disable adaptive retrieval");
    console.error("  --limit, -l     Number of source documents (default: 5)");
    console.error("\nExamples:");
    console.error('  ask.js "What was I working on yesterday?"');
    console.error('  ask.js "How did I fix the auth bug?" --grounding');
    console.error('  ask.js "What are the key decisions?" --sources');
    process.exit(1);
  }
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const memoryPath = resolve(projectDir, ".claude/mind.mv2");
  const { use, create } = await loadSDK();
  const { memvid, isNew } = await openMemorySafely(memoryPath, use, create);
  if (isNew || !memvid) {
    console.log("\u2705 Memory initialized! No memories to ask about yet.\n");
    process.exit(0);
  }
  try {
    const mv = memvid;
    let askOptions = {
      k: args.limit,
      mode: args.mode
    };
    if (args.adaptive) {
      askOptions.adaptive = true;
      askOptions.minRelevancy = 0.5;
      askOptions.maxK = 15;
      askOptions.adaptiveStrategy = "combined";
    }
    let modeLabel = args.mode === "auto" ? "hybrid" : args.mode === "sem" ? "semantic" : "lexical";
    console.log(`Asking (${modeLabel}${args.adaptive ? " + adaptive" : ""})...
`);
    let result;
    try {
      result = await mv.ask(args.question, askOptions);
    } catch (askError) {
      const errorMessage = askError instanceof Error ? askError.message : String(askError);
      if ((args.mode === "sem" || args.mode === "auto") && (errorMessage.includes("embedding") || errorMessage.includes("vector") || errorMessage.includes("LexIndex") || errorMessage.includes("index"))) {
        console.log("Note: Falling back to lexical search (embeddings/index not available)\n");
        askOptions = { k: args.limit, mode: "lex" };
        if (args.adaptive) {
          askOptions.adaptive = true;
          askOptions.minRelevancy = 0.5;
          askOptions.maxK = 15;
          askOptions.adaptiveStrategy = "combined";
        }
        modeLabel = "lexical (fallback)";
        result = await mv.ask(args.question, askOptions);
      } else {
        throw askError;
      }
    }
    if (result.answer) {
      console.log("Answer:", result.answer);
      if (args.showGrounding && result.grounding) {
        const g = result.grounding;
        const labelColor = g.label === "HIGH" ? "\x1B[32m" : g.label === "MEDIUM" ? "\x1B[33m" : "\x1B[31m";
        const reset = "\x1B[0m";
        console.log("\n--- Grounding Info ---");
        console.log(`Score: ${(g.score * 100).toFixed(0)}% ${labelColor}[${g.label}]${reset}`);
        console.log(`Grounded: ${g.grounded_sentences || 0}/${g.sentence_count || 0} sentences`);
        if (g.has_warning) {
          console.log(`\u26A0\uFE0F  Warning: ${g.warning_reason || "Answer may not be well-grounded"}`);
        }
      }
      if (args.showSources && result.hits && result.hits.length > 0) {
        console.log("\n--- Sources ---");
        for (const hit of result.hits.slice(0, 5)) {
          const title = hit.title || "Untitled";
          const score = hit.score?.toFixed(2) || "N/A";
          console.log(`\u2022 [${score}] ${title}`);
        }
      }
    } else {
      console.log("No direct answer found. Searching for relevant memories...\n");
      const searchResults = await mv.find(args.question, askOptions);
      if (!searchResults.hits || searchResults.hits.length === 0) {
        console.log("No relevant memories found for your question.");
        process.exit(0);
      }
      console.log("Relevant memories:\n");
      for (const hit of searchResults.hits) {
        const title = hit.title || "Untitled";
        const score = hit.score?.toFixed(2) || "N/A";
        const snippet = (hit.snippet || "").slice(0, 300).replace(/\n/g, " ");
        console.log(`\u2022 [${score}] ${title}`);
        console.log(`  ${snippet}${snippet.length >= 300 ? "..." : ""}
`);
      }
    }
  } catch (error) {
    console.error("Error:", error);
    process.exit(1);
  }
}
main();
//# sourceMappingURL=ask.js.map
//# sourceMappingURL=ask.js.map