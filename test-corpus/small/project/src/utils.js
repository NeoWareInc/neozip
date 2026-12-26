export function handleError(err) {
  console.error("Error:", err instanceof Error ? err.message : String(err));
}

export function formatTimestamp(date = new Date()) {
  return date.toISOString();
}
