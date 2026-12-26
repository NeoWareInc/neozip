/**
 * ZipWiki query surface used by `neozip wiki`.
 * neozip-wiki is CommonJS and exports the same access API these verbs call.
 */
import * as neozipWiki from 'neozip-wiki';

export type ZipwikiAccess = typeof neozipWiki;

export function loadZipwikiAccess(): Promise<ZipwikiAccess> {
  return Promise.resolve(neozipWiki);
}
