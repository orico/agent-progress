import * as esbuild from 'esbuild';

const shared = { bundle: true, format: 'cjs', platform: 'node', target: 'node18', logLevel: 'info' };
await esbuild.build({ ...shared, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', external: ['vscode'] });
await esbuild.build({ ...shared, entryPoints: ['src/cli.ts'], outfile: 'dist/progress.js' });
