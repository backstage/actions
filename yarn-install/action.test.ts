import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from '@jest/globals';

describe('yarn-install action', () => {
  it('does not pass the install flag through Yarn configuration', () => {
    const action = readFileSync(join(__dirname, 'action.yml'), 'utf8');

    expect(action).not.toMatch(/^\s+YARN_[A-Z_]*INSTALL_FLAG:/m);
    expect(action).toContain(
      'INSTALL_FLAG: ${{ steps.yarn-cache.outputs.install-flag }}',
    );
    expect(action).toContain('run: yarn install "$INSTALL_FLAG"');
  });

  it('restores from the latest cache and only saves when enabled', () => {
    const action = readFileSync(join(__dirname, 'action.yml'), 'utf8');

    expect(action).not.toMatch(/uses: actions\/cache@/);
    expect(action).toContain(
      'restore-keys: |\n          ${{ inputs.cache-prefix }}-node_modules-\n',
    );
    const saveSteps = action.match(/uses: actions\/cache\/save@.*\n.*\n/g);
    expect(saveSteps).toHaveLength(2);
    for (const step of saveSteps!) {
      expect(step).toContain("if: inputs.save-cache == 'true'");
    }
  });

  it('saves caches under the keys computed before install', () => {
    const action = readFileSync(join(__dirname, 'action.yml'), 'utf8');

    const saveSteps = action.match(
      /uses: actions\/cache\/save@[\s\S]*?key: .*/g,
    );
    expect(saveSteps).toHaveLength(2);
    for (const step of saveSteps!) {
      expect(step).not.toContain('hashFiles');
      expect(step).toMatch(
        /key: \$\{\{ steps\.cache-\w+\.outputs\.cache-primary-key \}\}/,
      );
    }
  });
});
