## Report progress to the side bar

The Agent Progress side bar shows every session's percent done, finish time and state. It only knows what you tell it. For any work with more than one step, or longer than a few minutes, report with `node ~/.claude/progress/progress.js`:

| When | Command |
|---|---|
| Before starting, and again if the steps change | `plan "Short title" "Stage" "> Subtask" "Stage"` (`>` marks a subtask; the command prints each step's number) |
| A step begins, or ends | `start 2`, `done 2.1` |
| A step works through many items | `count 2 31 52` (done, total). Better: have the long program run it itself as it goes |
| Before ending a turn because you need the user | `hold "what you need from them"` |
| All the work is over | `finish` |

Only counted items give a percent inside a step and a finish time, so count whatever can be counted, or split a long step into subtasks. A job's first `count` should come as it starts. Write titles and step names in plain English. Report real counts only. A subagent does not make its own plan; the session that started it reports.
