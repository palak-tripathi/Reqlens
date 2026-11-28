import { build } from 'esbuild';

await build({
  entryPoints: ['server/vercelHandler.ts'],
  outfile: 'api/_handler.cjs',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  packages: 'external',
  sourcemap: false,
  logLevel: 'info',
  footer: {
    js: 'if (module.exports && typeof module.exports.default === "function") { var __fn = module.exports.default; module.exports = __fn; module.exports.default = __fn; }',
  },
});
