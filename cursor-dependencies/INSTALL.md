# Cursor Hooks Quick Install Guide

> Quick setup for Memvid Mind persistent memory in Cursor

---

## Prerequisites

### 1. Node.js (v18 or higher)

```bash
# Check if Node.js is installed
node --version
# Should output: v18.x.x or higher (v24+ recommended)

# If not installed, use nvm:
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash
source ~/.zshrc  # or ~/.bashrc
nvm install 24
nvm use 24
```

### 2. Find Your Node.js Path

```bash
which node
# Example output: /Users/YOUR_USERNAME/.nvm/versions/node/v24.5.0/bin/node
```

**Save this path** - you'll need it for configuration.

---

## Dependencies

| Dependency | Version | Purpose |
|------------|---------|---------|
| **Node.js** | v18+ | Runtime for hooks |
| **@memvid/sdk** | latest | Memory storage SDK |
| **Cursor IDE** | v2026.01+ | Hook support required |

The `@memvid/sdk` dependency is bundled in `node_modules/` - no separate installation needed.

---

## Installation Steps

### Step 1: Copy Files to Cursor

```bash
# Create the hooks directory
mkdir -p ~/.cursor/hooks/claude-brain

# Copy all files from cursor-dependencies
cp -r /path/to/claude-brain/cursor-dependencies/* ~/.cursor/hooks/claude-brain/

# Copy hooks.json to parent directory
cp ~/.cursor/hooks/claude-brain/hooks.json ~/.cursor/hooks.json
```

**Or as a one-liner:**

```bash
mkdir -p ~/.cursor/hooks/claude-brain && \
cp -r /path/to/claude-brain/cursor-dependencies/* ~/.cursor/hooks/claude-brain/ && \
cp ~/.cursor/hooks/claude-brain/hooks.json ~/.cursor/hooks.json
```

### Step 2: Install Memvid SDK

```bash
cd ~/.cursor/hooks/claude-brain
npm install @memvid/sdk
```

### Step 3: Configure Node.js Path

Edit `~/.cursor/hooks/claude-brain/run-hook.sh`:

```bash
# Open the file
nano ~/.cursor/hooks/claude-brain/run-hook.sh
# or
code ~/.cursor/hooks/claude-brain/run-hook.sh
```

Find this line:

```bash
export PATH="/Users/YOUR_USERNAME/.nvm/versions/node/v24.5.0/bin:$PATH"
```

**Replace with YOUR Node.js path** from Step 2 of Prerequisites.

### Step 4: Make Script Executable

```bash
chmod +x ~/.cursor/hooks/claude-brain/run-hook.sh
```

### Step 5: Verify Installation

```bash
# Check directory structure
ls -la ~/.cursor/hooks/claude-brain/

# Expected output:
# hooks/           ← Hook scripts
# node_modules/    ← Dependencies (after npm install)
# scripts/         ← CLI utilities
# index.js         ← SDK bundle
# run-hook.sh      ← Hook runner
# hooks.json       ← Hook config (copy of)
# INSTALL.md       ← This file

# Check hooks are present
ls ~/.cursor/hooks/claude-brain/hooks/

# Expected: 6 .js files
# after-agent-response.js
# before-submit-prompt.js
# post-tool-use.js
# session-start.js
# smart-install.js
# stop.js

# Check hooks.json in correct location
cat ~/.cursor/hooks.json
```

---

## Directory Structure After Installation

```
~/.cursor/
├── hooks.json                              ← Main config (Cursor reads this)
└── hooks/
    └── claude-brain/
        ├── run-hook.sh                     ← Hook runner script
        ├── index.js                        ← Memvid SDK bundle
        ├── hooks.json                      ← Backup copy
        ├── INSTALL.md                      ← This file
        ├── node_modules/                   ← Dependencies
        │   └── @memvid/
        │       └── sdk/                    ← Memvid SDK
        ├── hooks/                          ← Hook scripts
        │   ├── smart-install.js
        │   ├── session-start.js
        │   ├── before-submit-prompt.js
        │   ├── post-tool-use.js
        │   ├── after-agent-response.js
        │   └── stop.js
        └── scripts/                        ← CLI utilities
            ├── ask.js
            ├── find.js
            ├── stats.js
            └── timeline.js
```

---

## Configuration Files

### ~/.cursor/hooks.json

This is the main configuration file that Cursor reads:

```json
{
  "version": 1,
  "hooks": {
    "sessionStart": [
      { "command": "./hooks/claude-brain/run-hook.sh smart-install", "timeout": 30 },
      { "command": "./hooks/claude-brain/run-hook.sh session-start", "timeout": 10 }
    ],
    "beforeSubmitPrompt": [
      { "command": "./hooks/claude-brain/run-hook.sh before-submit-prompt", "timeout": 5 }
    ],
    "postToolUse": [
      { "command": "./hooks/claude-brain/run-hook.sh post-tool-use", "timeout": 10 }
    ],
    "afterAgentResponse": [
      { "command": "./hooks/claude-brain/run-hook.sh after-agent-response", "timeout": 10 }
    ],
    "stop": [
      { "command": "./hooks/claude-brain/run-hook.sh stop", "timeout": 30 }
    ]
  }
}
```

### run-hook.sh

The hook runner script handles:
- Setting up Node.js PATH
- Reading JSON input from Cursor
- Executing the appropriate hook
- Logging for debugging

**Key configuration:**

```bash
# Update this to YOUR Node.js path
export PATH="/Users/YOUR_USERNAME/.nvm/versions/node/v24.5.0/bin:$PATH"

# Enable/disable debug logging (1 = enabled)
export MEMVID_MIND_DEBUG="1"
```

---

## Testing the Installation

### Test 1: Manual Hook Execution

```bash
# Test that hooks can execute
echo '{"conversation_id":"test","workspace_roots":["/tmp"]}' | \
  ~/.cursor/hooks/claude-brain/run-hook.sh session-start

# Should output JSON with "continue": true
```

### Test 2: Cursor Agent Session

```bash
cd ~/any-project
agent "Hello, what is this project?"
```

Check logs:

```bash
tail -f ~/.cursor/hooks/claude-brain/hooks.log
```

You should see:
```
[2026-02-04 21:00:00] HOOK: smart-install
[2026-02-04 21:00:00] HOOK: session-start
[memvid-mind] Session starting: abc123...
```

### Test 3: Memory Recall

Start a new session:

```bash
agent "What did we discuss in the last session?"
```

The AI should now reference the previous conversation!

---

## Troubleshooting

### "command not found: node"

**Cause:** Node.js path not configured correctly.

**Fix:** Update `run-hook.sh` with your actual Node.js path:

```bash
# Find your Node.js path
which node

# Edit run-hook.sh and update the PATH line
nano ~/.cursor/hooks/claude-brain/run-hook.sh
```

### "Cannot find module '@memvid/sdk'"

**Cause:** Dependencies not installed.

**Fix:**
```bash
cd ~/.cursor/hooks/claude-brain
npm install @memvid/sdk
```

### Hooks Not Firing

**Cause:** `hooks.json` not in correct location or permissions issue.

**Fix:**
```bash
# Verify hooks.json location
ls -la ~/.cursor/hooks.json

# Verify script is executable
chmod +x ~/.cursor/hooks/claude-brain/run-hook.sh

# Restart Cursor IDE
```

### Memory Saved to Wrong Location

**Cause:** Project directory not detected correctly.

**Fix:** Memories are stored in `<project>/.claude/mind.mv2`. Ensure you're running Cursor from the project root:

```bash
cd /path/to/your/project
cursor .
```

### View Debug Logs

```bash
# Real-time log viewing
tail -f ~/.cursor/hooks/claude-brain/hooks.log

# Clear logs
echo "" > ~/.cursor/hooks/claude-brain/hooks.log
```

---

## Updating

When a new version of claude-brain is released:

```bash
cd /path/to/claude-brain
git pull
npm install
npm run build

# Re-copy to Cursor
cp -r cursor-dependencies/* ~/.cursor/hooks/claude-brain/
```

---

## Uninstalling

```bash
# Remove hooks configuration
rm ~/.cursor/hooks.json

# Remove hooks directory
rm -rf ~/.cursor/hooks/claude-brain/

# Optional: Remove project memories
find ~ -name "mind.mv2" -path "*/.claude/*" -delete
```

---

## Quick Reference

| Task | Command |
|------|---------|
| View logs | `tail -f ~/.cursor/hooks/claude-brain/hooks.log` |
| Clear logs | `echo "" > ~/.cursor/hooks/claude-brain/hooks.log` |
| Test hook | `echo '{}' \| ~/.cursor/hooks/claude-brain/run-hook.sh session-start` |
| Check Node path | `which node` |
| Install SDK | `cd ~/.cursor/hooks/claude-brain && npm install @memvid/sdk` |
| Make executable | `chmod +x ~/.cursor/hooks/claude-brain/run-hook.sh` |

---

## Support

For issues and updates, visit the main repository.
