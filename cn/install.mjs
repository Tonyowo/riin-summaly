// Register only in the deployment launcher. Upstream src/ stays unchanged.
import { readFileSync, writeFileSync } from 'node:fs';
const file = new URL('../bin/summaly-server.ts', import.meta.url);
const original = readFileSync(file, 'utf8');
const anchor = 'await app.register(Summaly, cfg.summaly);';
if (!original.includes(anchor)) throw Error('Check upstream launcher before installing');
if (!original.includes('../cn/plugins.mjs')) {
	const imports = "import { general } from '../src/general.js';\nimport { createPlugins } from '../cn/plugins.mjs';\n";
	const registration = 'cfg.summaly.plugins = [...(cfg.summaly.plugins ?? []), ...createPlugins(general)];';
	writeFileSync(file, original.replace('import Fastify', imports + 'import Fastify').replace(anchor, registration + '\n' + anchor));
}
