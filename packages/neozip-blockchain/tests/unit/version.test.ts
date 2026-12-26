import { VERSION } from '../../src/version';
import pkg from '../../package.json';

test('VERSION matches package.json', () => {
  expect(VERSION).toBe(pkg.version);
});
