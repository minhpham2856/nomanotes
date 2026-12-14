import esbuild from 'esbuild';
import builtins from 'builtin-modules';

const watch = process.argv.includes('--watch');

const context = await esbuild.context({
	entryPoints: ['src/main.ts'],
	bundle: true,
	external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*', ...builtins],
	format: 'cjs',
	target: 'es2022',
	platform: 'browser',
	logLevel: 'info',
	sourcemap: watch ? 'inline' : false,
	minify: !watch,
	treeShaking: true,
	loader: { '.svg': 'text', '.png': 'dataurl' },
	outfile: 'main.js',
});

if (watch) await context.watch();
else {
	await context.rebuild();
	await context.dispose();
}
