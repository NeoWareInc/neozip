import * as fs from "fs";

export class ResourceLimiter {
  private maxFileSize: number;
  private maxEntries: number;
  private timeoutMs: number;

  constructor(maxFileSize: number, maxEntries: number, timeoutSeconds: number) {
    this.maxFileSize = maxFileSize;
    this.maxEntries = maxEntries;
    this.timeoutMs = timeoutSeconds * 1000;
  }

  async checkFileSize(filePath: string): Promise<void> {
    try {
      const stats = await fs.promises.stat(filePath);
      if (stats.size > this.maxFileSize) {
        const sizeMB = (stats.size / 1024 / 1024).toFixed(1);
        const maxMB = (this.maxFileSize / 1024 / 1024).toFixed(1);
        throw new Error(
          `File size ${sizeMB} MB exceeds limit of ${maxMB} MB`
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("exceeds limit")) throw err;
      // File may not exist yet (output), that's fine
    }
  }

  checkEntryCount(count: number): void {
    if (count > this.maxEntries) {
      throw new Error(
        `ZIP contains ${count} entries, exceeding limit of ${this.maxEntries}`
      );
    }
  }

  async withTimeout<T>(operation: () => Promise<T>, label: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      return await Promise.race([
        operation(),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener("abort", () =>
            reject(new Error(`Operation "${label}" timed out after ${this.timeoutMs / 1000}s`))
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}
