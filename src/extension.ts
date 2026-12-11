/**
 * The fixed part of the side bar: it only hosts the panel. Everything it shows comes from the
 * board file, which is loaded again whenever it changes, so updates need no window reload.
 */
import * as path from 'path';
import * as vscode from 'vscode';
import { BOARD_FILE, BoardModule, isBoardModule } from './boardModule';
import { progressHome } from './core/paths';
import { firstLoadable, hotLoader } from './hotModule';

const REFRESH_MS = 5_000;

/** The installed board file first; the copy packed with this extension if that one is missing or unusable. */
function boardSources(context: vscode.ExtensionContext): Array<() => BoardModule> {
  return [path.join(progressHome(), BOARD_FILE), context.asAbsolutePath(path.join('dist', BOARD_FILE))]
    .map((file) => hotLoader(file, isBoardModule));
}

function render(view: vscode.WebviewView, sources: Array<() => BoardModule>): void {
  const config = vscode.workspace.getConfiguration('agentProgress');
  const keep = {
    finishedMs: config.get('keepFinishedMinutes', 30) * 60_000,
    stoppedMs: config.get('keepStoppedHours', 24) * 3_600_000,
  };
  let html: string;
  try {
    html = firstLoadable(sources).renderPage(keep, Date.now());
  } catch (error) {
    html = `<p>Could not load the board: ${String(error).replace(/</g, '&lt;')}</p>`;
  }
  // Writing the same page again would reset the scroll position.
  if (view.webview.html !== html) view.webview.html = html;
}

export function activate(context: vscode.ExtensionContext): void {
  const sources = boardSources(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('agentProgress.board', {
      resolveWebviewView(view) {
        // Only the board's own script, which keeps folded sections open across redraws.
        view.webview.options = { enableScripts: true };
        render(view, sources);
        const timer = setInterval(() => view.visible && render(view, sources), REFRESH_MS);
        view.onDidChangeVisibility(() => view.visible && render(view, sources));
        view.onDidDispose(() => clearInterval(timer));
      },
    }),
  );
}
