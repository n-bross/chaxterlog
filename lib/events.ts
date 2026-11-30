export type ChaxterEvent = {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  description?: string;
  createdAt: string;
  createdBy?: string;
};

export type ChaxterEventInput = {
  id?: string;
  date: string; // YYYY-MM-DD
  title: string;
  description?: string;
};

// Event dates are stored and listed within this window (see convex/events.ts list defaults).
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

function calendarDay(year: number, month: number, day: number): string | null {
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** Accepts exactly YYYY-MM-DD, YYYYMMDD, DD.MM.YYYY or DD/MM/YYYY and rejects impossible dates. */
export function normalizeDate(input: string): string | null {
  const trimmed = input.trim();
  const iso = trimmed.match(/^(\d{4})(-?)(\d{2})\2(\d{2})$/);
  if (iso) return calendarDay(Number(iso[1]), Number(iso[3]), Number(iso[4]));
  const de = trimmed.match(/^(\d{1,2})([./])(\d{1,2})\2(\d{4})$/);
  if (de) return calendarDay(Number(de[4]), Number(de[3]), Number(de[1]));
  return null;
}

// Content lines are NAME;PARAM="a:b":VALUE; the value starts at the first colon outside quotes.
function splitContentLine(line: string): { name: string; value: string } | null {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ":" && !quoted) {
      return { name: line.slice(0, i).split(";")[0].trim().toUpperCase(), value: line.slice(i + 1).trim() };
    }
  }
  return null;
}

/**
 * Parses iCalendar (.ics) string content and extracts all VEVENT items.
 */
export function parseIcsContent(content: string): ChaxterEventInput[] {
  const events: ChaxterEventInput[] = [];
  const lines = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");

  // Unfold folded lines (lines starting with space or tab)
  const unfolded: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }

  let inEvent = false;
  let nested = 0; // depth of components inside the VEVENT, e.g. VALARM
  let currentStart = "";
  let currentSummary = "";
  let currentDesc = "";

  for (const rawLine of unfolded) {
    const parsed = splitContentLine(rawLine.trim());
    if (!parsed) continue;
    const { name, value } = parsed;
    const component = value.toUpperCase();
    if (name === "BEGIN") {
      if (inEvent) nested++;
      else if (component === "VEVENT") {
        inEvent = true;
        nested = 0;
        currentStart = "";
        currentSummary = "";
        currentDesc = "";
      }
      continue;
    }
    if (name === "END") {
      if (!inEvent) continue;
      if (nested > 0) { nested--; continue; }
      if (component === "VEVENT") {
        // DTSTART is a date (20261025) or a date-time (20261025T140000Z); only the date counts.
        const date = currentSummary ? normalizeDate(currentStart.split("T")[0]) : null;
        if (date) {
          events.push({
            date,
            title: unescapeIcs(currentSummary),
            description: currentDesc ? unescapeIcs(currentDesc) : undefined,
          });
        }
        inEvent = false;
      }
      continue;
    }

    if (!inEvent || nested > 0) continue;
    if (name === "DTSTART") currentStart = value;
    else if (name === "SUMMARY") currentSummary = value;
    else if (name === "DESCRIPTION") currentDesc = value;
  }

  return events;
}

function unescapeIcs(str: string): string {
  return str.replace(/\\([\\;,nN])/g, (_, char: string) => (char === "n" || char === "N" ? " " : char)).trim();
}

// Splits one line at the delimiter, keeping delimiters inside "quoted" fields and unescaping "".
function splitDelimited(line: string, delimiter: string): string[] {
  const parts: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      parts.push(field.trim());
      field = "";
    } else field += char;
  }
  parts.push(field.trim());
  return parts;
}

// The first tab, semicolon or comma outside quotes decides the delimiter.
function findDelimiter(line: string): string | null {
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === "\t" || char === ";" || char === ",")) return char;
  }
  return null;
}

/**
 * Parses CSV / TSV (Excel paste) or text lines:
 * Formats supported:
 * 2026-10-25; Titel; Beschreibung
 * 25.10.2026, Titel
 * 25.10.2026\tTitel\tBeschreibung
 * 25.10.2026 - Titel
 */
export function parseTextOrCsvContent(content: string): ChaxterEventInput[] {
  const events: ChaxterEventInput[] = [];
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  for (const line of lines) {
    const delimiter = findDelimiter(line);
    if (delimiter) {
      const [datePart = "", titlePart = "", descPart] = splitDelimited(line, delimiter).map((p) => p.replace(/^'|'$/g, "").trim());
      const date = normalizeDate(datePart);
      if (date && titlePart) {
        events.push({
          date,
          title: titlePart,
          description: descPart || undefined,
        });
        continue;
      }
    }

    // Plain text: a date, then a separator, then the whole rest as the title ("25.10.2026 - Planung - Phase 2").
    const dateMatch = line.match(/^(\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4})(?:\s*-\s*|:\s*|\s+)(.+)$/);
    if (dateMatch) {
      const date = normalizeDate(dateMatch[1]);
      const title = dateMatch[2].trim();
      if (date && title) {
        events.push({ date, title });
      }
    }
  }

  return events;
}

/** True for iCalendar content: a BEGIN:VCALENDAR or BEGIN:VEVENT line, in any letter case. */
export function isIcsContent(content: string): boolean {
  return /^BEGIN:(VCALENDAR|VEVENT)\s*$/im.test(content);
}

/**
 * Universal auto-detection parser for imported file or pasted text content.
 */
export function parseEventImport(content: string): ChaxterEventInput[] {
  if (isIcsContent(content)) return parseIcsContent(content);
  return parseTextOrCsvContent(content);
}
