# Claude-Brain Integration with Ada Protocol

> How persistent memory enables cross-task continuity in sequential task execution

---

## The Problem: Context Loss Between Tasks

The Ada protocol's `run.sh` script executes tasks **sequentially**, each in a **fresh chat session**:

```bash
# From run.sh - each task gets a NEW chat
execute_single_task() {
  local CHAT_ID
  CHAT_ID=$(create_chat_with_error_check "Task '$TASK_ID' chat creation")
  # ... runs cursor-agent with fresh context
}
```

When executing a PRD's tasks in sequence (e.g., PRD-428 with 8 tasks):

```
TASK-PRD-428-FR-1 → TASK-PRD-428-FR-2 → ... → TASK-PRD-428-TC-ALL
```

Each task starts with **zero memory** of what happened in previous tasks. The AI doesn't know:

- What files were created/modified in earlier tasks
- What architectural decisions were made
- What patterns were established
- What issues were encountered

---

## How Claude-Brain Solves This

Claude-brain hooks into the **Cursor agent lifecycle** and creates a **persistent memory layer**:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         TASK EXECUTION FLOW                                 │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  TASK-FR-1 (Chat A)                                                         │
│  ├─ sessionStart hook → Injects memories from previous sessions             │
│  ├─ beforeSubmitPrompt → Captures: "Implement row click navigation"         │
│  ├─ postToolUse → Captures: "Created DetailView.tsx", "Modified routes"     │
│  ├─ afterAgentResponse → Captures: "Used React Router with useParams"       │
│  └─ stop hook → Stores session summary to mind.mv2                          │
│                                                                             │
│                    ↓ Memory persists in .claude/mind.mv2                    │
│                                                                             │
│  TASK-FR-2 (Chat B - NEW CONTEXT)                                           │
│  ├─ sessionStart hook → Injects: "Last session created DetailView.tsx,      │
│  │                                used React Router patterns..."            │
│  ├─ AI now knows what was built in FR-1 and can build upon it               │
│  └─ ...continues with awareness of prior work                               │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## What Gets Captured Per Task

For each task in your PRD sequence:

| Hook | What's Captured | Example |
|------|----------------|---------|
| `beforeSubmitPrompt` | The task prompt itself | "Implement row click navigation from table to detail view" |
| `postToolUse` | Every file operation | "✏️ Created src/views/DetailView.tsx", "📖 Read TASK-PRD-428-FR-1.yaml" |
| `afterAgentResponse` | AI's decisions/explanations | "Used useParams() hook for row ID extraction" |
| `stop` | Session summary | "Task FR-1: Created DetailView, configured routes, added back button" |

---

## What Gets Injected Into Next Task

When the next task starts, the `sessionStart` hook loads and injects context:

```markdown
<memvid-mind-context>
# 🧠 Claude Mind Active

📁 Project: **ttc-rainbows-end-engineering-tests-react**
💾 Memory: 15 observations stored

## 📋 Recent Session Activity

### ✏️ Files Modified
- src/views/DetailView.tsx (1 hour ago)
- src/routes/index.tsx (1 hour ago)
- src/components/TransportTable.tsx (1 hour ago)

### 📖 Files Reviewed
- TASK-PRD-428-FR-1.yaml

## 💬 Recent Conversations
- User asked: "Implement row click navigation..."
- AI: "Created DetailView component with useParams for row ID extraction.
       Used React Router's navigate() for state preservation..."
</memvid-mind-context>
```

---

## Why This Matters for Task Dependencies

Ada task files can have **dependencies**:

```yaml
# TASK-PRD-428-FR-3.yaml might depend on FR-1 and FR-2
dependencies:
  - TASK-PRD-428-FR-1  # Row navigation must exist
  - TASK-PRD-428-FR-2  # Detail view structure must exist
```

### Without Claude-Brain

- FR-3 starts fresh, doesn't know what FR-1/FR-2 created
- May create duplicate code or incompatible patterns
- May re-implement things that already exist
- No awareness of architectural decisions made earlier

### With Claude-Brain

- FR-3 sees: "DetailView.tsx already exists with useParams"
- Builds upon existing patterns instead of reinventing
- Maintains consistency across the entire PRD implementation
- Understands the established architecture

---

## The Complete Data Flow

```
┌──────────────────────────────────────────────────────────────────────────┐
│                        ADA PROTOCOL WORKFLOW                              │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  ada-as-a-service/coder/run.sh                                           │
│         │                                                                │
│         ├─→ Reads task_order.json                                        │
│         │                                                                │
│         ├─→ For each TASK-PRD-*.yaml:                                    │
│         │     │                                                          │
│         │     └─→ cursor-agent --resume $CHAT_ID "$PROMPT"               │
│         │              │                                                 │
│         │              │  ┌─────────────────────────────────────────┐    │
│         │              └──│        CURSOR HOOKS FIRE                │    │
│         │                 │                                         │    │
│         │                 │  sessionStart → Load memories           │    │
│         │                 │  beforeSubmitPrompt → Capture prompt    │    │
│         │                 │  postToolUse → Capture file ops         │    │
│         │                 │  afterAgentResponse → Capture answers   │    │
│         │                 │  stop → Summarize session               │    │
│         │                 │                                         │    │
│         │                 │         ↓                               │    │
│         │                 │  .claude/mind.mv2 (persistent storage)  │    │
│         │                 └─────────────────────────────────────────┘    │
│         │                                                                │
│         └─→ commit_changes() after each task                             │
│                                                                          │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## Task Execution Phases

### Phase 1: Setup & Initialization
```
run.sh starts → sessionStart hook fires → No prior memories yet
```

### Phase 2: Planning
```
Planning phase → Creates TASK-*.yaml files → Session captured to mind.mv2
```

### Phase 3: Implementation (Task-Based)
```
For each task in task_order.json:
  1. New chat created (fresh context)
  2. sessionStart injects memories from ALL prior tasks
  3. Task executes with awareness of prior work
  4. postToolUse captures each file operation
  5. afterAgentResponse captures AI's explanations
  6. stop captures session summary
  7. commit_changes() saves to git
  8. Next task begins with accumulated memory
```

---

## The Key Benefit: Cross-Task Continuity

When `run.sh` executes with `TASK_BASED=true`:

```bash
TASK_BASED=true ./run.sh
```

The tasks don't run in isolation anymore. Each task benefits from:

| Benefit | Description |
|---------|-------------|
| **Architectural Continuity** | "We're using React Router v6 with this pattern" |
| **File Awareness** | "DetailView.tsx exists at src/views/" |
| **Decision Memory** | "We chose to preserve table state via URL params" |
| **Error Avoidance** | "This approach failed in FR-1, use this instead" |
| **Pattern Consistency** | "Previous tasks used this component structure" |

This transforms task execution from **N independent attempts** into **one coherent implementation** that builds progressively.

---

## Memory Storage Location

Memories are stored per-project:

```
<project-root>/.claude/mind.mv2
```

For Ada protocol projects:
```
ttc-rainbows-end-engineering-tests-react/
├── .ada/
│   └── PRD-428/
│       ├── planning/
│       │   ├── tasks/
│       │   │   ├── TASK-PRD-428-FR-1.yaml
│       │   │   └── ...
│       │   └── task_order.json
│       └── implementation/
│           └── task_chats.log
└── .claude/
    └── mind.mv2  ← Persistent memory across all tasks
```

---

## Example: 8-Task PRD Execution

```
┌────────────────────────────────────────────────────────────────────────────┐
│  PRD-428: Benchmarking Table Enhancement                                   │
├────────────────────────────────────────────────────────────────────────────┤
│                                                                            │
│  Task 1: FR-1 (Row Click Navigation)                                       │
│  └─ Creates: DetailView.tsx, routes/index.tsx                              │
│  └─ Memory: "Created DetailView with useParams for row ID"                 │
│                                                                            │
│  Task 2: FR-2 (Detail View Layout)                                         │
│  └─ Knows: DetailView.tsx exists from FR-1                                 │
│  └─ Extends: Adds layout components to existing DetailView                 │
│  └─ Memory: "Extended DetailView with header, content sections"            │
│                                                                            │
│  Task 3: FR-3 (Back Navigation)                                            │
│  └─ Knows: DetailView and routes from FR-1, FR-2                           │
│  └─ Adds: Back button using established navigate() pattern                 │
│  └─ Memory: "Added back navigation preserving table state"                 │
│                                                                            │
│  Task 4: FR-4 (Data Display)                                               │
│  └─ Knows: Full component structure from FR-1,2,3                          │
│  └─ Adds: Data fetching and display in existing layout                     │
│                                                                            │
│  ... continues with accumulated knowledge ...                              │
│                                                                            │
│  Task 8: TC-ALL (Test Coverage)                                            │
│  └─ Knows: Every file created, every pattern used                          │
│  └─ Creates: Comprehensive tests covering all prior implementations        │
│                                                                            │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## Querying Memories

You can query the accumulated memories:

```bash
# Ask about past sessions
node /path/to/claude-brain/dist/scripts/ask.js "What files did FR-1 create?"

# Search for specific topics
node /path/to/claude-brain/dist/scripts/find.js "DetailView"

# View timeline of activity
node /path/to/claude-brain/dist/scripts/timeline.js
```

---

## Summary

| Without Claude-Brain | With Claude-Brain |
|---------------------|-------------------|
| Each task is isolated | Tasks build on prior work |
| No memory of prior decisions | Architectural continuity |
| May duplicate code | Extends existing code |
| Inconsistent patterns | Consistent patterns |
| 8 independent attempts | 1 coherent implementation |

Claude-brain transforms the Ada protocol's task-based execution from a series of isolated operations into a continuous, memory-aware implementation process.
