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

// src/scripts/find.ts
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
    query: "",
    limit: 10,
    mode: "auto",
    // Default to hybrid
    adaptive: true,
    // Default to adaptive
    minRelevancy: 0.5,
    maxK: 25,
    strategy: "combined"
  };
  const positionalArgs = [];
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg === "--limit" || arg === "-l") {
      result.limit = parseInt(args[++i] || "10", 10);
    } else if (arg === "--mode" || arg === "-m") {
      const mode = args[++i];
      if (mode === "lex" || mode === "sem" || mode === "auto") {
        result.mode = mode;
      }
    } else if (arg === "--adaptive") {
      result.adaptive = true;
    } else if (arg === "--no-adaptive") {
      result.adaptive = false;
    } else if (arg === "--min-relevancy") {
      result.minRelevancy = parseFloat(args[++i] || "0.5");
    } else if (arg === "--max-k") {
      result.maxK = parseInt(args[++i] || "25", 10);
    } else if (arg === "--strategy") {
      result.strategy = args[++i] || "combined";
    } else if (!arg.startsWith("-")) {
      positionalArgs.push(arg);
    }
    i++;
  }
  result.query = positionalArgs.join(" ");
  return result;
}
async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.query) {
    console.error("Usage: find.js <query> [options]");
    console.error("\nOptions:");
    console.error("  --limit, -l     Number of results (default: 10)");
    console.error("  --mode, -m      Search mode: lex, sem, auto (default: auto)");
    console.error("  --adaptive      Enable adaptive retrieval (default: true)");
    console.error("  --no-adaptive   Disable adaptive retrieval");
    console.error("  --min-relevancy Minimum relevancy 0.0-1.0 (default: 0.5)");
    console.error("  --max-k         Maximum results for adaptive (default: 25)");
    console.error("  --strategy      Strategy: combined, cliff, elbow, relative, absolute");
    console.error("\nExamples:");
    console.error('  find.js "authentication"                    # Hybrid + adaptive');
    console.error('  find.js "error handling" --mode lex         # Lexical only');
    console.error('  find.js "how does auth work" --mode sem     # Semantic only');
    console.error('  find.js "config" --no-adaptive --limit 20   # Fixed top-k');
    process.exit(1);
  }
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const memoryPath = resolve(projectDir, ".claude/mind.mv2");
  const { use, create } = await loadSDK();
  const { memvid, isNew } = await openMemorySafely(memoryPath, use, create);
  if (isNew || !memvid) {
    console.log("\u2705 Memory initialized! No memories to search yet.\n");
    process.exit(0);
  }
  try {
    let searchOptions = {
      k: args.limit,
      mode: args.mode
    };
    if (args.adaptive) {
      searchOptions.adaptive = true;
      searchOptions.minRelevancy = args.minRelevancy;
      searchOptions.maxK = args.maxK;
      searchOptions.adaptiveStrategy = args.strategy;
    }
    let modeLabel = args.mode === "auto" ? "hybrid" : args.mode === "sem" ? "semantic" : "lexical";
    console.log(`Searching (${modeLabel}${args.adaptive ? " + adaptive" : ""})...`);
    let results;
    try {
      results = await memvid.find(args.query, searchOptions);
    } catch (searchError) {
      const errorMessage = searchError instanceof Error ? searchError.message : String(searchError);
      if ((args.mode === "sem" || args.mode === "auto") && (errorMessage.includes("embedding") || errorMessage.includes("vector"))) {
        console.log("Note: Falling back to lexical search (embeddings not available)");
        searchOptions = { k: args.limit, mode: "lex" };
        if (args.adaptive) {
          searchOptions.adaptive = true;
          searchOptions.minRelevancy = args.minRelevancy;
          searchOptions.maxK = args.maxK;
          searchOptions.adaptiveStrategy = args.strategy;
        }
        modeLabel = "lexical (fallback)";
        results = await memvid.find(args.query, searchOptions);
      } else {
        throw searchError;
      }
    }
    const hits = results.hits || [];
    if (hits.length === 0) {
      console.log(`
No memories found for: "${args.query}"`);
      if (args.adaptive) {
        console.log("Tip: Try --no-adaptive to see all results above threshold");
      }
      process.exit(0);
    }
    const adaptiveInfo = results.adaptive_info;
    if (adaptiveInfo) {
      console.log(`
Adaptive: returned ${adaptiveInfo.results_returned} of ${adaptiveInfo.total_candidates} candidates`);
      console.log(`Cutoff: ${adaptiveInfo.cutoff_score?.toFixed(2)} (${adaptiveInfo.cutoff_reason})`);
    }
    console.log(`
Found ${results.total_hits || hits.length} memories for: "${args.query}"
`);
    for (const hit of hits) {
      const title = hit.title || "Untitled";
      const score = hit.score?.toFixed(2) || "N/A";
      const snippet = (hit.snippet || "").slice(0, 200).replace(/\n/g, " ");
      const labels = hit.labels?.slice(0, 3).join(", ") || "";
      console.log(`[${labels || "memory"}] ${title}`);
      console.log(`  Score: ${score} | URI: ${hit.uri || ""}`);
      console.log(`  ${snippet}${snippet.length >= 200 ? "..." : ""}`);
      console.log();
    }
  } catch (error) {
    console.error("Error searching memories:", error);
    process.exit(1);
  }
}
main();
//# sourceMappingURL=find.js.map
//# sourceMappingURL=find.js.map