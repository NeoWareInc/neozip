import { processEntries, type ExtractOptions, type ExtractResult } from './extract';

/** Restore every file as a stream and check it without writing anything. */
export async function verifyPrunedArchive(
  path: string,
  opts: ExtractOptions = {}
): Promise<ExtractResult> {
  return processEntries(path, opts);
}
