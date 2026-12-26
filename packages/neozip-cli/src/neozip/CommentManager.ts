/**
 * CommentManager - Handles archive and file comments for ZIP files
 */

import * as fs from 'fs';
import * as readline from 'readline';

export interface CommentOptions {
  archiveComment?: string;
  fileComments?: { [filename: string]: string };
  interactive?: boolean;
  commentFile?: string;
}

export interface CommentResult {
  success: boolean;
  archiveComment?: string;
  fileComments?: { [filename: string]: string };
  error?: string;
}

export class CommentManager {
  static setArchiveComment(zip: any, comment: string): boolean {
    try {
      if (zip && typeof zip.setZipComment === 'function') {
        zip.setZipComment(comment);
        return true;
      }
      return false;
    } catch (error) {
      console.error('Error setting archive comment:', error);
      return false;
    }
  }

  static getArchiveComment(zip: any): string | null {
    try {
      if (zip && typeof zip.getZipComment === 'function') {
        return zip.getZipComment();
      }
      return null;
    } catch (error) {
      console.error('Error getting archive comment:', error);
      return null;
    }
  }

  static setFileComment(entry: any, comment: string): boolean {
    try {
      if (entry && typeof entry.comment !== 'undefined') {
        entry.comment = comment;
        return true;
      }
      return false;
    } catch (error) {
      console.error('Error setting file comment:', error);
      return false;
    }
  }

  static getFileComment(entry: any): string | null {
    try {
      if (entry && typeof entry.comment !== 'undefined') {
        return entry.comment || null;
      }
      return null;
    } catch (error) {
      console.error('Error getting file comment:', error);
      return null;
    }
  }

  static async readCommentsFromFile(filePath: string): Promise<CommentResult> {
    try {
      if (!fs.existsSync(filePath)) {
        return { success: false, error: `Comment file not found: ${filePath}` };
      }

      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split('\n');
      
      let archiveComment = '';
      const fileComments: { [filename: string]: string } = {};
      let currentFile = '';
      let currentComment = '';

      for (const line of lines) {
        const trimmedLine = line.trim();
        if (!trimmedLine) {
          if (currentFile && currentComment) {
            fileComments[currentFile] = currentComment.trim();
            currentFile = '';
            currentComment = '';
          }
          continue;
        }
        if (trimmedLine.includes(':')) {
          if (currentFile && currentComment) {
            fileComments[currentFile] = currentComment.trim();
          }
          const colonIndex = trimmedLine.indexOf(':');
          currentFile = trimmedLine.substring(0, colonIndex).trim();
          currentComment = trimmedLine.substring(colonIndex + 1).trim();
        } else {
          if (currentFile) {
            currentComment += (currentComment ? '\n' : '') + trimmedLine;
          } else {
            archiveComment += (archiveComment ? '\n' : '') + trimmedLine;
          }
        }
      }

      if (currentFile && currentComment) {
        fileComments[currentFile] = currentComment.trim();
      }

      return {
        success: true,
        archiveComment: archiveComment || undefined,
        fileComments: Object.keys(fileComments).length > 0 ? fileComments : undefined
      };
    } catch (error) {
      return {
        success: false,
        error: `Error reading comment file: ${error instanceof Error ? error.message : String(error)}`
      };
    }
  }

  static async promptForArchiveComment(): Promise<string> {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => {
      rl.question('Enter archive comment (press Enter twice to finish):\n', (comment) => {
        const lines: string[] = [comment];
        const readLine = () => {
          rl.question('', (line) => {
            if (line.trim() === '') {
              rl.close();
              resolve(lines.join('\n').trim());
            } else {
              lines.push(line);
              readLine();
            }
          });
        };
        readLine();
      });
    });
  }

  static async promptForFileComments(filenames: string[]): Promise<{ [filename: string]: string }> {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const fileComments: { [filename: string]: string } = {};
    for (const filename of filenames) {
      const comment = await new Promise<string>((resolve) => {
        rl.question(`Enter comment for ${filename}: `, (input) => resolve(input.trim()));
      });
      if (comment) fileComments[filename] = comment;
    }
    rl.close();
    return fileComments;
  }

  static async promptForFileCommentsOnly(filenames: string[]): Promise<{ [filename: string]: string }> {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const fileComments: { [filename: string]: string } = {};
    for (const filename of filenames) {
      const comment = await new Promise<string>((resolve) => {
        rl.question(`Enter comment for ${filename}: `, (input) => resolve(input.trim()));
      });
      if (comment) fileComments[filename] = comment;
    }
    rl.close();
    return fileComments;
  }

  static applyComments(zip: any, entries: any[], options: CommentOptions): CommentResult {
    try {
      let success = true;
      const errors: string[] = [];
      if (options.archiveComment) {
        if (!this.setArchiveComment(zip, options.archiveComment)) {
          success = false;
          errors.push('Failed to set archive comment');
        }
      }
      if (options.fileComments) {
        for (const [filename, comment] of Object.entries(options.fileComments)) {
          const entry = entries.find((e: any) => e.filename === filename);
          if (entry) {
            if (!this.setFileComment(entry, comment)) {
              success = false;
              errors.push(`Failed to set comment for ${filename}`);
            }
          } else {
            success = false;
            errors.push(`File not found: ${filename}`);
          }
        }
      }
      return { success, archiveComment: options.archiveComment, fileComments: options.fileComments, error: errors.length > 0 ? errors.join('; ') : undefined };
    } catch (error) {
      return { success: false, error: `Error applying comments: ${error instanceof Error ? error.message : String(error)}` };
    }
  }

  static applyFileCommentToEntry(entry: any, filename: string, fileComments: { [filename: string]: string }): boolean {
    try {
      if (fileComments[filename]) {
        return this.setFileComment(entry, fileComments[filename]);
      }
      return true;
    } catch (error) {
      console.error(`Error applying file comment to ${filename}:`, error);
      return false;
    }
  }
}

export default CommentManager;


