import { handleError } from "./utils.js";

export function hello(name: string): string {
  return `Hello, ${name}!`;
}

export function main(): void {
  try {
    console.log(hello("NeoZip"));
  } catch (err) {
    handleError(err);
  }
}
