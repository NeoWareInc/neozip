/**
 * Format constants, entry shapes, frontmatter, and classification. Safe in
 * Node and the browser (no `node:*` imports).
 */
export * from "./constants.js";
export * from "./entry.js";
export * from "./frontmatter.js";
export * from "./text-source.js";
export { yamlEscape } from "./yaml.js";
export {
  classifyDocument,
  guessDocumentTypeFromName,
  type CategoryScore,
  type Classification,
  type ClassifyInput,
} from "./classify.js";
