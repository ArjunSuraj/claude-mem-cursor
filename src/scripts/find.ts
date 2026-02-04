#!/usr/bin/env node
/**
 * Memvid Mind - Find Script
 *
 * Search memories using the SDK with hybrid search and adaptive retrieval.
 * 
 * Usage:
 *   find.js <query> [options]
 * 
 * Options:
 *   --limit, -l     Number of results (default: 10)
 *   --mode, -m      Search mode: lex, sem, auto (default: auto)
 *   --adaptive      Enable adaptive retrieval (default: true)
 *   --no-adaptive   Disable adaptive retrieval
 *   --min-relevancy Minimum relevancy threshold 0.0-1.0 (default: 0.5)
 *   --max-k         Maximum results for adaptive (default: 25)
 *   --strategy      Adaptive strategy: combined, cliff, elbow, relative, absolute
 */

import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openMemorySafely } from "./utils.js";

// Ensure dependencies are installed before importing SDK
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
        timeout: 120000,
      });
    } catch {
      console.error("Failed to install dependencies. Please run: npm install");
      process.exit(1);
    }
  }
}

// Dynamic import for SDK
async function loadSDK() {
  await ensureDeps();
  return await import("@memvid/sdk");
}

interface ParsedArgs {
  query: string;
  limit: number;
  mode: "lex" | "sem" | "auto";
  adaptive: boolean;
  minRelevancy: number;
  maxK: number;
  strategy: string;
}

function parseArgs(args: string[]): ParsedArgs {
  const result: ParsedArgs = {
    query: "",
    limit: 10,
    mode: "auto",  // Default to hybrid
    adaptive: true, // Default to adaptive
    minRelevancy: 0.5,
    maxK: 25,
    strategy: "combined",
  };

  const positionalArgs: string[] = [];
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

  // Get memory file path
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const memoryPath = resolve(projectDir, ".claude/mind.mv2");

  // Load SDK dynamically
  const { use, create } = await loadSDK();

  // Open memory safely (handles corrupted files)
  const { memvid, isNew } = await openMemorySafely(memoryPath, use, create);

  if (isNew || !memvid) {
    console.log("✅ Memory initialized! No memories to search yet.\n");
    process.exit(0);
  }

  try {
    // Build search options
    let searchOptions: Record<string, unknown> = {
      k: args.limit,
      mode: args.mode,
    };

    // Add adaptive options if enabled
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
      results = await (memvid as any).find(args.query, searchOptions);
    } catch (searchError: unknown) {
      // Fall back to lexical if semantic/hybrid fails (no embeddings)
      const errorMessage = searchError instanceof Error ? searchError.message : String(searchError);
      if ((args.mode === "sem" || args.mode === "auto") && 
          (errorMessage.includes("embedding") || errorMessage.includes("vector"))) {
        console.log("Note: Falling back to lexical search (embeddings not available)");
        searchOptions = { k: args.limit, mode: "lex" };
        if (args.adaptive) {
          searchOptions.adaptive = true;
          searchOptions.minRelevancy = args.minRelevancy;
          searchOptions.maxK = args.maxK;
          searchOptions.adaptiveStrategy = args.strategy;
        }
        modeLabel = "lexical (fallback)";
        results = await (memvid as any).find(args.query, searchOptions);
      } else {
        throw searchError;
      }
    }

    // SDK returns { hits: [...], context: ..., total_hits: ... }
    const hits = results.hits || [];

    if (hits.length === 0) {
      console.log(`\nNo memories found for: "${args.query}"`);
      if (args.adaptive) {
        console.log("Tip: Try --no-adaptive to see all results above threshold");
      }
      process.exit(0);
    }

    // Show adaptive info if available
    const adaptiveInfo = results.adaptive_info;
    if (adaptiveInfo) {
      console.log(`\nAdaptive: returned ${adaptiveInfo.results_returned} of ${adaptiveInfo.total_candidates} candidates`);
      console.log(`Cutoff: ${adaptiveInfo.cutoff_score?.toFixed(2)} (${adaptiveInfo.cutoff_reason})`);
    }

    console.log(`\nFound ${results.total_hits || hits.length} memories for: "${args.query}"\n`);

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
