import * as vscode from 'vscode';
import { readBoard } from './core/board';
import { boardHtml, pageHtml } from './view/html';

const REFRESH_MS = 5_000;

function render(view: vscode.WebviewView): void {
  const config = vscode.workspace.getConfiguration('agentProgress');
  const keep = {
    finishedMs: config.get('keepFinishedMinutes', 30) * 60_000,
    stoppedMs: config.get('keepStoppedHours', 24) * 3_600_000,
  };
  const now = Date.now();
  let html: string;
  try {
    html = pageHtml(boardHtml(readBoard(keep, now), now));
  } catch (error) {
    html = pageHtml(`<p>Could not read progress: ${String(error).replace(/</g, '&lt;')}</p>`);
  }
  // Writing the same page again would reset the scroll position.
  if (view.webview.html !== html) view.webview.html = html;
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('agentProgress.board', {
      resolveWebviewView(view) {
        render(view);
        const timer = setInterval(() => view.visible && render(view), REFRESH_MS);
        view.onDidChangeVisibility(() => view.visible && render(view));
        view.onDidDispose(() => clearInterval(timer));
      },
    }),
  );
}
