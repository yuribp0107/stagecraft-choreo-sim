import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function collectTsFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      files.push(...collectTsFiles(full));
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      files.push(full);
    }
  }
  return files;
}

describe('architectural invariant: strict Engine / UI separation', () => {
  it('ensures src/engine and src/validator never import UI frameworks or DOM APIs', () => {
    const root = process.cwd();
    const files = [
      ...collectTsFiles(join(root, 'src', 'engine')),
      ...collectTsFiles(join(root, 'src', 'validator')),
    ];

    expect(files.length).toBeGreaterThanOrEqual(8);

    const forbiddenImports = /\bfrom\s+['"](react|react-dom|zustand|lucide-react)/;
    const forbiddenGlobals = /\b(window|document|HTMLCanvasElement|CanvasRenderingContext2D|AudioContext)\b/;

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      expect(content, `${file} must not import UI packages`).not.toMatch(forbiddenImports);
      expect(content, `${file} must not reference browser DOM globals`).not.toMatch(
        forbiddenGlobals,
      );
    }
  });
});
