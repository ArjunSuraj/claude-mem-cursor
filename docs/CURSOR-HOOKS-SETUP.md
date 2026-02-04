# Memvid Mind - Cursor Hooks Setup Guide

> Persistent memory and context injection for Cursor AI Agent sessions

## Overview

Memvid Mind is a hook-based system that gives Cursor's AI agent persistent memory across sessions. It captures:

- **User prompts** - What you ask the AI
- **AI responses** - What the AI tells you
- **Tool operations** - Files read, edited, or created
- **Session summaries** - Automatic end-of-session recap

This enables the AI to recall previous conversations, understand project history, and provide contextually aware assistance.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           MEMVID MIND SYSTEM                                │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐  │
│  │   Cursor    │───▶│   Hooks     │───▶│  Memvid SDK │───▶│  mind.mv2   │  │
│  │   Agent     │    │  (Node.js)  │    │  (Storage)  │    │  (Memory)   │  │
│  └─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘  │
│                                                                             │
│  Per-project memory: <project>/.claude/mind.mv2                            │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Complete Hook Flow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  SESSION START                                                              │
│  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  │
│                                                                             │
│  1. smart-install    → Ensures node_modules are available                   │
│  2. session-start    → Loads memories & injects context to AI               │
│                                                                             │
│  Output: Recent observations, file activity, session summaries              │
└─────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  USER SUBMITS PROMPT                                                        │
│  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  │
│                                                                             │
│  3. before-submit-prompt → Captures user's question/request                 │
│                                                                             │
│  Stored as: "💬 User asked: <question>"                                     │
└─────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  AI USES TOOLS                                                              │
│  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  │
│                                                                             │
│  4. post-tool-use (per tool) → Captures file operations                     │
│                                                                             │
│  Stored as:                                                                 │
│    • "📖 Reviewed <file>" (Read operations)                                 │
│    • "✏️ Modified <file>" (Edit/StrReplace operations)                      │
│    • "📝 Created <file>" (Write operations)                                 │
│    • "🔧 Executed <command>" (Shell operations)                             │
└─────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  AI RESPONDS                                                                │
│  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  │
│                                                                             │
│  5. after-agent-response → Captures AI's answer                             │
│                                                                             │
│  Stored as: "🤖 AI: <response summary>"                                     │
│  Classified as: solution | discovery | decision | warning | success         │
└─────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  SESSION ENDS                                                               │
│  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  │
│                                                                             │
│  6. stop → Captures session summary & file changes                          │
│                                                                             │
│  Stored as:                                                                 │
│    • Files modified in last 5 minutes                                       │
│    • Session summary with metadata                                          │
│    • Tags and labels for searchability                                      │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Prerequisites

- **Node.js** v18+ (v24 recommended)
- **Cursor IDE** with hooks support (v2026.01+)
- **npm** or **pnpm** package manager

---

## Installation

### Step 1: Clone and Build claude-brain

```bash
# Clone the repository
git clone https://github.com/anthropics/claude-brain.git
cd claude-brain

# Install dependencies
npm install

# Build the project
npm run build
```

### Step 2: Create Cursor Hooks Directory

```bash
# Create the hooks directory structure
mkdir -p ~/.cursor/hooks/claude-brain/hooks

# Copy built hooks
cp dist/hooks/*.js ~/.cursor/hooks/claude-brain/hooks/
cp dist/index.js ~/.cursor/hooks/claude-brain/

# Copy node_modules (required for Memvid SDK)
cp -r node_modules ~/.cursor/hooks/claude-brain/
```

### Step 3: Create the Hook Runner Script

Create `~/.cursor/hooks/claude-brain/run-hook.sh`:

```bash
#!/bin/bash
# Claude Brain Hook Runner
# Handles PATH and environment setup for Cursor hooks

# Log file for debugging
LOG_FILE="$HOME/.cursor/hooks/claude-brain/hooks.log"

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# Set up environment
export CLAUDE_PLUGIN_ROOT="$SCRIPT_DIR"

# IMPORTANT: Update this path to your Node.js installation
export PATH="/Users/YOUR_USERNAME/.nvm/versions/node/v24.5.0/bin:$PATH"

# Enable debug logging (optional, set to 0 to disable)
export MEMVID_MIND_DEBUG="1"

# Get the hook name from argument
HOOK_NAME="$1"

# Read stdin into a variable (hooks receive JSON via stdin)
INPUT=$(cat)

# Log the hook execution with input
echo "[$(date '+%Y-%m-%d %H:%M:%S')] HOOK: $HOOK_NAME" >> "$LOG_FILE"
echo "[$(date '+%Y-%m-%d %H:%M:%S')] INPUT: ${INPUT:0:500}" >> "$LOG_FILE"

# Run the hook and capture output
OUTPUT=$(echo "$INPUT" | node "$SCRIPT_DIR/hooks/$HOOK_NAME.js" 2>> "$LOG_FILE")
EXIT_CODE=$?

# Log result
echo "[$(date '+%Y-%m-%d %H:%M:%S')] RESULT ($EXIT_CODE): ${OUTPUT:0:200}..." >> "$LOG_FILE"

# Output the result to stdout (for Cursor to read)
echo "$OUTPUT"
exit $EXIT_CODE
```

Make it executable:

```bash
chmod +x ~/.cursor/hooks/claude-brain/run-hook.sh
```

### Step 4: Configure Cursor Hooks

Create or update `~/.cursor/hooks.json`:

```json
{
  "version": 1,
  "hooks": {
    "sessionStart": [
      {
        "command": "./hooks/claude-brain/run-hook.sh smart-install",
        "timeout": 30
      },
      {
        "command": "./hooks/claude-brain/run-hook.sh session-start",
        "timeout": 10
      }
    ],
    "beforeSubmitPrompt": [
      {
        "command": "./hooks/claude-brain/run-hook.sh before-submit-prompt",
        "timeout": 5
      }
    ],
    "postToolUse": [
      {
        "command": "./hooks/claude-brain/run-hook.sh post-tool-use",
        "timeout": 10
      }
    ],
    "afterAgentResponse": [
      {
        "command": "./hooks/claude-brain/run-hook.sh after-agent-response",
        "timeout": 10
      }
    ],
    "stop": [
      {
        "command": "./hooks/claude-brain/run-hook.sh stop",
        "timeout": 30
      }
    ]
  }
}
```

### Step 5: Verify Installation

```bash
# Check directory structure
ls -la ~/.cursor/hooks/claude-brain/

# Expected output:
# hooks/           (directory with .js files)
# node_modules/    (directory with dependencies)
# index.js         (main SDK bundle)
# run-hook.sh      (hook runner script)

# Check hooks are present
ls ~/.cursor/hooks/claude-brain/hooks/

# Expected output:
# after-agent-response.js
# before-submit-prompt.js
# post-tool-use.js
# session-start.js
# smart-install.js
# stop.js
```

---

## Directory Structure

After installation, your setup should look like:

```
~/.cursor/
├── hooks.json                          # Hook configuration
└── hooks/
    └── claude-brain/
        ├── run-hook.sh                 # Hook runner script
        ├── index.js                    # Memvid SDK bundle
        ├── hooks.log                   # Debug log (auto-created)
        ├── node_modules/               # Dependencies
        │   └── @memvid/sdk/            # Memvid SDK
        └── hooks/
            ├── smart-install.js        # Dependency checker
            ├── session-start.js        # Context injector
            ├── before-submit-prompt.js # Prompt capturer
            ├── post-tool-use.js        # Tool operation capturer
            ├── after-agent-response.js # Response capturer
            └── stop.js                 # Session summarizer
```

---

## Memory Storage

Memories are stored per-project in:

```
<project-root>/.claude/mind.mv2
```

This file contains:
- Observations (tool use, prompts, responses)
- Session summaries
- Metadata and tags

---

## Testing the Setup

### Test 1: Basic Session

```bash
cd ~/your-project
agent "What is this project about?"
```

Check the logs:
```bash
tail -f ~/.cursor/hooks/claude-brain/hooks.log
```

You should see:
```
[2026-02-04 20:45:00] HOOK: smart-install
[2026-02-04 20:45:00] HOOK: session-start
[memvid-mind] Session starting: abc123...
[2026-02-04 20:45:01] HOOK: before-submit-prompt
[memvid-mind] Capturing user prompt...
[2026-02-04 20:45:05] HOOK: post-tool-use
[memvid-mind] Tool received: Read
[2026-02-04 20:45:10] HOOK: after-agent-response
[memvid-mind] Capturing agent response...
[2026-02-04 20:45:15] HOOK: stop
[memvid-mind] Session complete. Total memories: 5
```

### Test 2: Memory Recall

Start a new session and ask about the previous one:

```bash
agent "What did we discuss in the last session?"
```

The AI should now recall the previous conversation!

---

## Querying Memories

### Using the CLI Scripts

```bash
# Ask a question about past sessions
node /path/to/claude-brain/dist/scripts/ask.js "What files did I modify yesterday?"

# Search for specific topics
node /path/to/claude-brain/dist/scripts/find.js "authentication"

# View memory statistics
node /path/to/claude-brain/dist/scripts/stats.js

# View timeline of activity
node /path/to/claude-brain/dist/scripts/timeline.js
```

### Using the SDK Programmatically

```typescript
import { Mind } from "claude-brain";

async function queryMemories() {
  const mind = await Mind.open();
  
  // Get recent observations
  const recent = await mind.getRecentObservations(10);
  
  // Search memories
  const results = await mind.search("login component");
  
  // Get session summaries
  const summaries = await mind.getSessionSummaries(5);
}
```

---

## Hook Details

### sessionStart

**When:** Agent session begins  
**Purpose:** Inject context from previous sessions  
**Output:** `additional_context` with recent memories

**Sample context injected:**
```
<memvid-mind-context>
# 🧠 Claude Mind Active

📁 Project: **my-project**
💾 Memory: 47 observations stored

## 📋 Recent Session Activity

### ✏️ Files Modified
- src/components/Login.tsx (2 hours ago)
- src/utils/auth.ts (2 hours ago)

### 📖 Files Reviewed
- package.json (3 hours ago)
- README.md (3 hours ago)

## 💬 Recent Conversations
- User asked about login component implementation
- AI explained the authentication flow
</memvid-mind-context>
```

### beforeSubmitPrompt

**When:** User submits a prompt  
**Purpose:** Capture the user's question/request  
**Captures:** Prompt text, attached files

### postToolUse

**When:** After each tool operation  
**Purpose:** Track file operations  
**Captures:** File reads, edits, creates, shell commands

### afterAgentResponse

**When:** After AI responds  
**Purpose:** Capture AI's answers  
**Captures:** Response text, classified by type (solution/discovery/warning/success)

### stop

**When:** Session ends  
**Purpose:** Summarize session activity  
**Captures:** Files modified in session, session metadata

---

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `MEMVID_MIND_DEBUG` | Enable debug logging | `0` |
| `CLAUDE_PROJECT_DIR` | Override project directory | Auto-detected |
| `CLAUDE_PLUGIN_ROOT` | Plugin installation directory | Auto-detected |

### Adjusting Memory Limits

In the hook files, you can adjust:

```typescript
// Maximum prompt length to store
const MAX_PROMPT_LENGTH = 1000;

// Maximum response length to store
const MAX_RESPONSE_LENGTH = 1500;

// Minimum response length to capture
const MIN_RESPONSE_LENGTH = 50;

// Time window for file change detection (stop hook)
const FIVE_MINUTES = 5 * 60 * 1000;
```

---

## Troubleshooting

### Hooks Not Firing

1. **Check hooks.json location:**
   ```bash
   cat ~/.cursor/hooks.json
   ```

2. **Verify script permissions:**
   ```bash
   chmod +x ~/.cursor/hooks/claude-brain/run-hook.sh
   ```

3. **Check Node.js path in run-hook.sh:**
   ```bash
   which node
   # Update PATH in run-hook.sh with this path
   ```

### "command not found: node"

Update the PATH in `run-hook.sh` to include your Node.js installation:

```bash
# For nvm users
export PATH="$HOME/.nvm/versions/node/v24.5.0/bin:$PATH"

# For Homebrew users
export PATH="/opt/homebrew/bin:$PATH"

# For system Node.js
export PATH="/usr/local/bin:$PATH"
```

### Memory Not Found

Ensure the project has a `.claude/` directory:

```bash
mkdir -p /path/to/your/project/.claude
```

### Debug Logging

Enable debug output:

```bash
export MEMVID_MIND_DEBUG=1
```

View logs in real-time:

```bash
tail -f ~/.cursor/hooks/claude-brain/hooks.log
```

### Memory in Wrong Location

Check that `workspace_roots` is being passed by Cursor:

```bash
grep "workspace_roots" ~/.cursor/hooks/claude-brain/hooks.log
```

If missing, the hooks will fall back to `process.cwd()`.

---

## Updating

When updating claude-brain:

```bash
cd /path/to/claude-brain
git pull
npm install
npm run build

# Redeploy to Cursor
cp dist/hooks/*.js ~/.cursor/hooks/claude-brain/hooks/
cp dist/index.js ~/.cursor/hooks/claude-brain/
cp -r node_modules ~/.cursor/hooks/claude-brain/
```

---

## Uninstalling

```bash
# Remove hooks configuration
rm ~/.cursor/hooks.json

# Remove hooks directory
rm -rf ~/.cursor/hooks/claude-brain/

# Remove project memories (optional, per-project)
rm -rf /path/to/project/.claude/mind.mv2
```

---

## Available Cursor Hook Events

| Hook Event | Description | Supported |
|------------|-------------|-----------|
| `sessionStart` | Agent session begins | ✅ |
| `sessionEnd` | Agent session ends | ❌ (use `stop`) |
| `beforeSubmitPrompt` | Before user prompt sent | ✅ |
| `postToolUse` | After tool execution | ✅ |
| `afterAgentResponse` | After AI responds | ✅ |
| `afterAgentThought` | After AI thinking | ❌ |
| `stop` | Session terminates | ✅ |
| `preToolUse` | Before tool execution | ❌ |
| `beforeShellExecution` | Before shell command | ❌ |
| `afterShellExecution` | After shell command | ❌ |
| `beforeReadFile` | Before file read | ❌ |
| `afterFileEdit` | After file edit | ❌ |

---

## License

MIT License - See [LICENSE](../LICENSE) for details.

---

## Support

- **Issues:** https://github.com/anthropics/claude-brain/issues
- **Documentation:** https://github.com/anthropics/claude-brain#readme
