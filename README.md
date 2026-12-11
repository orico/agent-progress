# Agent Progress

One narrow side bar for every Claude Code session on your machine: how far along it is,
when it should finish, and whether it needs you. For Cursor and VS Code.

<img src="docs/panel.png" alt="The side bar with a session that is holding, one active, one stopped and one finished" width="360">

*Sample data.*

| State | Meaning | Leaves the list |
|---|---|---|
| holding | Needs you: a question, a permission box, or work left when the turn ended | Never |
| active | Working, or a background job it started is running | Never |
| stopped | Session closed with work left | After 24 hours |
| finished | Work done, or nothing pending | After 30 minutes |

## Install

Needs Node 18 or newer and Claude Code. Tried on macOS with Cursor.

```sh
git clone https://github.com/orico/agent-progress.git
cd agent-progress
npm install && npm run setup
```

For another editor, name its command: `EDITOR_CLI=code npm run setup`.

`setup` changes three things:

| What | Where |
|---|---|
| Copies the `progress` command | `~/.claude/progress/` |
| Adds hooks that record when a session works, waits or ends | `~/.claude/settings.json` (the old file is saved in `~/.claude/progress/`) |
| Copies the board file, the code that draws the side bar | `~/.claude/progress/` |
| Installs the extension, only when it changed | Your editor |

Then **tell your agents to report**: paste [docs/agent-rule.md](docs/agent-rule.md) into
`~/.claude/CLAUDE.md`. Without it, sessions show their state but no percent or finish time.
Reload the editor window once, when no agent is working, because a reload stops them.

## Updating

Run `npm run setup` again. Most changes need no reload:

| What changed | What happens | Reload needed |
|---|---|---|
| What the side bar shows (anything under `src/core/` or `src/view/`) | `setup` copies the new board file to `~/.claude/progress/board.js`; the side bar loads it within 5 seconds | No |
| The extension itself (`src/extension.ts`, `src/hotModule.ts`, `src/boardModule.ts` or `package.json`) | `setup` reinstalls the extension | Yes, once |

`setup` tells you which of the two happened. If the board file is missing, or was built for a
different extension version, the side bar uses the copy packed inside the extension. Whoever changes
what `renderPage` takes or returns must raise `BOARD_CONTRACT` in [src/boardModule.ts](src/boardModule.ts).

To remove it, uninstall the extension and take the `progress.js` hooks and the rule out of those two files.

## Reading the numbers

| Shown | Meaning |
|---|---|
| Percent | Stages weigh the same, as do the subtasks inside a stage |
| `14:07` | Finish time from the pace of the items counted |
| `≥14:07` | No sooner than this: other work is left that nothing counts |
| `~20m` | A waiting step: how long the agent expects it to take (`"Train ~20m"` in the plan, or `progress estimate 2 20m`) |
| `~14:07` | Finish time from the agent's estimate; steps run one after another, so a waiting step starts when the one before it ends. A measured pace replaces it as soon as there is one |
| `…` and `3m` | A running step with nothing counted and no estimate: how long it has run |
| no time | Neither counted nor estimated, so there is no finish time to give |
| Total | The last line of a card: time left and finish time of the whole plan, for active and holding sessions |
| Top row | CPU, memory, disk and graphics chip in use, and macOS's heat warning level (degrees need administrator rights). Yellow from 70%, red from 90% |
| Tabs | Going (active, holding, stopped), Finished (last 5 hours), Archive (up to 7 days). Click a card's title to fold or open it |
| `+15m` | The finish time moved this much in the last 15 minutes |
| `104/742` | Items done; on hover when the side bar is narrow |

## Privacy

Everything stays on your machine; nothing is sent anywhere. The logs in
`~/.claude/progress/events/` hold the plan, the times, the project folder and the first
200 characters of your latest prompt.

## Limits

Open sessions are read from `~/.claude/sessions/`, which is not a documented format. If a
Claude Code update changes it, [src/core/liveSessions.ts](src/core/liveSessions.ts) is the file to fix.

Not made by or affiliated with Anthropic.
