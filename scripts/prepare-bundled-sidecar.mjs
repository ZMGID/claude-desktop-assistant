import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const serverRoot = path.join(projectRoot, 'server');
const resourcesRoot = path.join(projectRoot, 'src-tauri', 'resources-runtime', 'sidecar');
const bundledServerRoot = path.join(resourcesRoot, 'server');

const requiredPaths = [
  path.join(serverRoot, 'dist', 'index.js'),
  path.join(serverRoot, 'node_modules'),
];

for (const requiredPath of requiredPaths) {
  if (!fs.existsSync(requiredPath)) {
    throw new Error(
      `Missing required sidecar artifact: ${requiredPath}. Run \`npm run server:build\` and install server dependencies first.`,
    );
  }
}

fs.rmSync(resourcesRoot, { recursive: true, force: true });
fs.mkdirSync(bundledServerRoot, { recursive: true });

for (const entry of ['dist', 'node_modules', 'package.json', 'package-lock.json']) {
  const source = path.join(serverRoot, entry);
  if (!fs.existsSync(source)) continue;
  const target = path.join(bundledServerRoot, entry);
  fs.cpSync(source, target, { recursive: true });
}

console.log(`Prepared bundled sidecar resources at ${resourcesRoot}`);
