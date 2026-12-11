import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf8'));

// The plugin's errors (ValidationError …) must be instances of the host's @strapi/utils classes,
// otherwise Strapi's error middleware answers 500 instead of 400. A dependency gives the plugin its own copy.
describe('@strapi/utils is shared with the host app', () => {
  it('is a peer dependency, not a dependency', () => {
    expect(pkg.dependencies?.['@strapi/utils']).toBeUndefined();
    expect(pkg.peerDependencies?.['@strapi/utils']).toBeDefined();
  });
});
