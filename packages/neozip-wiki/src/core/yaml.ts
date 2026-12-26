/** Quote a scalar for OKF YAML frontmatter only when it needs quoting. */
export function yamlEscape(value: string): string {
  if (
    value === "" ||
    /[:#{}[\],&*!|>'"%@`]|^\s|\s$|\n/.test(value) ||
    value === "true" ||
    value === "false" ||
    value === "null"
  ) {
    return JSON.stringify(value);
  }
  return value;
}
