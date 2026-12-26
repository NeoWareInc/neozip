export interface TranslateResult {
  content: string;
  format: string;
  truncated?: boolean;
  mimeType: string;
}

export interface TranslateOptions {
  maxChars?: number;
}

export function translateText(content: string): TranslateResult {
  return {
    content,
    format: "text",
    mimeType: "text/plain",
  };
}

export function translateJson(content: string, options?: TranslateOptions): TranslateResult {
  const maxChars = options?.maxChars ?? 50000;

  try {
    const parsed = JSON.parse(content);
    const pretty = JSON.stringify(parsed, null, 2);

    if (pretty.length <= maxChars) {
      return {
        content: pretty,
        format: "json",
        mimeType: "application/json",
      };
    }

    const truncated = pretty.slice(0, maxChars);
    return {
      content: `${truncated}\n\n/* JSON truncated: ${pretty.length} characters total */`,
      format: "json",
      truncated: true,
      mimeType: "application/json",
    };
  } catch {
    return {
      content,
      format: "json-invalid",
      mimeType: "text/plain",
    };
  }
}

export function translateCsv(content: string, options?: TranslateOptions): TranslateResult {
  const maxChars = options?.maxChars ?? 20000;
  const maxRows = 50;
  const maxCols = 20;

  const lines = content.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length === 0) {
    return { content: "", format: "csv", mimeType: "text/markdown" };
  }

  const rows = lines.slice(0, maxRows + 1).map((line) => {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        cells.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells.slice(0, maxCols);
  });

  const colCount = Math.max(...rows.map((r) => r.length));
  const header = rows[0] ?? [];
  const dataRows = rows.slice(1);

  const pad = (cells: string[]) => {
    const padded = [...cells];
    while (padded.length < colCount) padded.push("");
    return padded;
  };

  const mdLines: string[] = [];
  mdLines.push(`| ${pad(header).join(" | ")} |`);
  mdLines.push(`| ${Array(colCount).fill("---").join(" | ")} |`);
  for (const row of dataRows) {
    mdLines.push(`| ${pad(row).join(" | ")} |`);
  }

  let result = mdLines.join("\n");
  let truncated = false;

  if (lines.length > maxRows + 1) {
    result += `\n\n/* CSV truncated: showing ${maxRows} of ${lines.length - 1} data rows */`;
    truncated = true;
  }
  if (result.length > maxChars) {
    result = result.slice(0, maxChars) + "\n\n/* CSV output truncated to fit character limit */";
    truncated = true;
  }

  return {
    content: result,
    format: "csv-markdown",
    truncated,
    mimeType: "text/markdown",
  };
}

export function translateContent(
  entryPath: string,
  content: string,
  options?: TranslateOptions
): TranslateResult {
  const ext = entryPath.includes(".")
    ? entryPath.slice(entryPath.lastIndexOf(".")).toLowerCase()
    : "";

  if (ext === ".json") return translateJson(content, options);
  if (ext === ".csv") return translateCsv(content, options);
  return translateText(content);
}
