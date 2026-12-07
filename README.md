# Agent Progress

A side bar (VS Code or Cursor) listing every Claude Code session on this machine:
percent done, finish time, and whether it is **active**, **holding** (needs you),
**stopped** (closed with work left) or **finished**.

## Install

    npm install && npm run setup

Copies the `progress` command to `~/.claude/progress/`, adds hooks to
`~/.claude/settings.json` (the old file is saved beside the command) and installs the
extension. Set `EDITOR_CLI` to use an editor other than Cursor. Reload the window.

## How agents report

    node ~/.claude/progress/progress.js plan "Title" "Stage" "> Subtask" "Stage"
    node ~/.claude/progress/progress.js start 2
    node ~/.claude/progress/progress.js count 2 31 52    # a long program can call this itself
    node ~/.claude/progress/progress.js done 2
    node ~/.claude/progress/progress.js hold "approve the next experiment"
    node ~/.claude/progress/progress.js finish

## What the numbers mean

- **Percent:** stages weigh the same, as do the subtasks inside a stage.
- **Finish time:** from the item pace when the only work left counts items; otherwise
  from the working time so far, marked *rough*. Waiting time is left out.
- **Cleared:** finished after 30 minutes, stopped after 24 hours (both are settings).
  Only the view is cleared; the logs in `~/.claude/progress/events/` stay.

Open sessions are read from `~/.claude/sessions/`, which is not a documented format.
If a Claude Code update changes it, `src/core/liveSessions.ts` is the file to fix.
