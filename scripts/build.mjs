import * as esbuild from 'esbuild';

const shared = { bundle: true, format: 'cjs', platform: 'node', target: 'node18', logLevel: 'info' };
// The fixed panel host. Changing it means reinstalling the extension and reloading the window.
await esbuild.build({ ...shared, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', external: ['vscode'] });
// Everything the panel shows. The extension loads a new copy of it without a reload.
await esbuild.build({ ...shared, entryPoints: ['src/boardFile.ts'], outfile: 'dist/board.js' });
await esbuild.build({ ...shared, entryPoints: ['src/cli.ts'], outfile: 'dist/progress.js' });
