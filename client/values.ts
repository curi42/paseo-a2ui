import { getAt, resolvePath } from "../shared/pointer";

/** Evaluation context: the surface data model and the current template scope. */
export interface Scope {
  model: unknown;
  /** Absolute pointer of the current template item, "" at the root. */
  base: string;
}

function isBinding(value: unknown): value is { "@path"?: unknown; path?: unknown } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Pointer that a `{ "@path" }` binding refers to, or null for literals. */
export function boundPath(value: unknown, scope: Scope): string | null {
  if (!isBinding(value)) return null;
  const raw = value["@path"] ?? value.path;
  if (typeof raw !== "string") return null;
  return resolvePath(raw, scope.base || "/");
}

/** Resolves a Dynamic value: literal, `{ "@path" }` binding, or a few renderer functions. */
export function resolve(value: unknown, scope: Scope): unknown {
  if (!isBinding(value)) return value;
  const pointer = boundPath(value, scope);
  if (pointer !== null) return getAt(scope.model, pointer);
  const call = (value as Record<string, unknown>)["@call"];
  const args = ((value as Record<string, unknown>).args ?? {}) as Record<string, unknown>;
  if (call === "formatString") {
    const template = String(resolve(args.value ?? args.template ?? "", scope) ?? "");
    return template.replace(/\$\{([^}]+)\}/g, (_m, p: string) => {
      const v = getAt(scope.model, resolvePath(p.trim(), scope.base || "/"));
      return v === undefined || v === null ? "" : String(v);
    });
  }
  if (call === "@index") {
    const last = scope.base.split("/").pop();
    return last && /^\d+$/.test(last) ? Number(last) : undefined;
  }
  return undefined;
}

export function asText(value: unknown, scope: Scope): string {
  const v = resolve(value, scope);
  if (v === undefined || v === null) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function asNumber(value: unknown, scope: Scope, fallback: number): number {
  const v = Number(resolve(value, scope));
  return Number.isFinite(v) ? v : fallback;
}

/** Resolves every value of an action context object. */
export function resolveContext(context: unknown, scope: Scope): Record<string, unknown> {
  if (!context || typeof context !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(context as Record<string, unknown>)) out[k] = resolve(v, scope);
  return out;
}

/** A2UI media URL rules: http(s) with a host, data:, or same-host relative paths. */
export function safeMediaUrl(raw: string): string | null {
  const url = raw.replace(/^[\s\u0000-\u001f]+|[\s\u0000-\u001f]+$/g, "");
  if (!url) return null;
  const head = url.slice(0, 32).replace(/[\t\n\r]/g, "").replace(/\\/g, "/").toLowerCase();
  if (head.startsWith("data:")) return url;
  if (/^https?:\/\/[^/]/.test(head)) return url;
  if (/^[a-z][a-z0-9+.-]*:/.test(head)) return null;
  if (head.startsWith("//")) return null;
  return null; // relative paths have no meaning inside the chat
}

const ICONS: Record<string, string> = {
  check: "✓", done: "✓", close: "✕", clear: "✕", add: "+", remove: "−", delete: "🗑",
  star: "★", starborder: "☆", favorite: "♥", favoriteborder: "♡", info: "ⓘ", warning: "⚠",
  error: "⛔", help: "?", search: "🔍", home: "⌂", settings: "⚙", edit: "✎", send: "➤",
  calendartoday: "📅", event: "📅", schedule: "🕒", alarm: "⏰", person: "👤", accountcircle: "👤",
  group: "👥", mail: "✉", email: "✉", phone: "☎", call: "☎", locationon: "📍", place: "📍",
  shoppingcart: "🛒", payment: "💳", attachmoney: "$", restaurant: "🍴", localdining: "🍴",
  fitnesscenter: "🏋", directionsrun: "🏃", water: "💧", localdrink: "🥤", bolt: "⚡",
  arrowforward: "→", arrowback: "←", arrowupward: "↑", arrowdownward: "↓", chevronright: "›",
  chevronleft: "‹", expandmore: "⌄", expandless: "⌃", menu: "☰", morevert: "⋮", refresh: "↻",
  thumbup: "👍", thumbdown: "👎", lightbulb: "💡", notifications: "🔔", lock: "🔒", share: "⇪",
  download: "⬇", upload: "⬆", play: "▶", playarrow: "▶", pause: "⏸", stop: "⏹", music: "♪",
  photo: "🖼", image: "🖼", camera: "📷", link: "🔗", flag: "⚑", bookmark: "🔖", trendingup: "📈",
};

export function iconGlyph(name: string): string {
  return ICONS[name.replace(/[^a-z]/gi, "").toLowerCase()] ?? "•";
}

/** Splits `**bold**` and `*italic*` runs; strips heading and list markers. */
export function inlineMarkdown(text: string): Array<{ text: string; bold?: boolean; italic?: boolean }> {
  const clean = text.replace(/^#{1,6}\s+/gm, "").replace(/^\s*[-*]\s+/gm, "• ");
  const parts: Array<{ text: string; bold?: boolean; italic?: boolean }> = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean))) {
    if (m.index > last) parts.push({ text: clean.slice(last, m.index) });
    if (m[1] !== undefined) parts.push({ text: m[1], bold: true });
    else if (m[2] !== undefined) parts.push({ text: m[2], italic: true });
    else parts.push({ text: m[3] });
    last = re.lastIndex;
  }
  if (last < clean.length) parts.push({ text: clean.slice(last) });
  return parts;
}
