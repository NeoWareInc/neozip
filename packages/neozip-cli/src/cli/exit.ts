/**
 * Process exit that keeps piped output whole.
 *
 * Writes to a pipe can be asynchronous, and `process.exit()` discards whatever
 * has not reached the OS yet. A command that prints a result and then exits must
 * leave through `exitAfterFlush`, or a large result is cut off mid-stream.
 */

/**
 * Wait until stdout and stderr have handed every queued byte to the OS.
 *
 * Never rejects. If the reader has closed the pipe (`neozip … | head`), the
 * rest of the output has nowhere to go, and the command keeps its own exit code.
 */
export async function flushStdio(): Promise<void> {
  await Promise.all([drain(process.stdout), drain(process.stderr)]);
}

/** Flush stdout and stderr, then end the process with `code`. */
export async function exitAfterFlush(code: number): Promise<never> {
  await flushStdio();
  process.exit(code);
}

function drain(stream: NodeJS.WriteStream): Promise<void> {
  // A failed write is reported to its callback and also emitted as 'error';
  // without a listener, that event would crash the process.
  stream.on('error', () => {});
  if (stream.destroyed) return Promise.resolve();
  return new Promise((resolve) => {
    stream.write('', () => resolve());
  });
}
