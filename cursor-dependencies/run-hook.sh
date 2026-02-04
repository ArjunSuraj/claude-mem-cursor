#!/bin/bash
# Claude Brain Hook Runner
# Handles PATH and environment setup for Cursor hooks

# Log file
LOG_FILE="$HOME/.cursor/hooks/claude-brain/hooks.log"

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# Set up environment
export CLAUDE_PLUGIN_ROOT="$SCRIPT_DIR"
export PATH="/Users/arjunlr/.nvm/versions/node/v24.5.0/bin:$PATH"
export MEMVID_MIND_DEBUG="1"

# Get the hook name from argument
HOOK_NAME="$1"

# Read stdin into a variable (hooks receive JSON via stdin)
INPUT=$(cat)

# Log the hook execution with input
echo "[$(date '+%Y-%m-%d %H:%M:%S')] HOOK: $HOOK_NAME" >> "$LOG_FILE"
echo "[$(date '+%Y-%m-%d %H:%M:%S')] INPUT: ${INPUT:0:500}" >> "$LOG_FILE"

# Run the hook and capture output (pipe the input to the hook)
OUTPUT=$(echo "$INPUT" | node "$SCRIPT_DIR/hooks/$HOOK_NAME.js" 2>> "$LOG_FILE")
EXIT_CODE=$?

# Log result
echo "[$(date '+%Y-%m-%d %H:%M:%S')] RESULT ($EXIT_CODE): ${OUTPUT:0:200}..." >> "$LOG_FILE"

# Output the result to stdout (for Cursor to read)
echo "$OUTPUT"
exit $EXIT_CODE
