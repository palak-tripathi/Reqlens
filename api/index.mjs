import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const handler = require('./_handler.cjs');

export default handler;
