import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { setAt } from "../shared/pointer";
import {
  BASIC_COMPONENTS,
  componentSchema,
  type A2uiComponent,
  type SurfaceData,
} from "../shared/surface";

const STORE_DIR = path.join(homedir(), ".paseo", "plugin-data", "a2ui");
const STORE_FILE = path.join(STORE_DIR, "surfaces.json");
const MAX_SURFACES = 300;
/** Daemon limit is 64 KiB per timeline row; keep a margin for the envelope. */
export const MAX_ROW_BYTES = 60 * 1024;

type Stored = SurfaceData & { agentId: string; updatedAt: number };

const known = new Set<string>(BASIC_COMPONENTS);
let store: Record<string, Stored> | null = null;

function key(agentId: string, surfaceId: string) {
  return `${agentId}\u0000${surfaceId}`;
}

function load(): Record<string, Stored> {
  if (store) return store;
  try {
    store = JSON.parse(readFileSync(STORE_FILE, "utf8")) as Record<string, Stored>;
  } catch {
    store = {};
  }
  return store;
}

function save() {
  const all = load();
  const entries = Object.entries(all);
  if (entries.length > MAX_SURFACES) {
    entries
      .sort((a, b) => a[1].updatedAt - b[1].updatedAt)
      .slice(0, entries.length - MAX_SURFACES)
      .forEach(([k]) => delete all[k]);
  }
  mkdirSync(STORE_DIR, { recursive: true });
  const tmp = `${STORE_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(all));
  renameSync(tmp, STORE_FILE);
}

const ID_RULE = /^[\p{L}_][\p{L}\p{N}_]*$/u;

function checkComponents(raw: unknown, problems: string[]): A2uiComponent[] {
  if (!Array.isArray(raw)) {
    problems.push("components must be an array");
    return [];
  }
  const out: A2uiComponent[] = [];
  raw.forEach((item, index) => {
    const parsed = componentSchema.safeParse(item);
    if (!parsed.success) {
      problems.push(`components[${index}] needs string "id" and "component"`);
      return;
    }
    const component = parsed.data;
    if (!known.has(component.component)) {
      problems.push(
        `components[${index}] (${component.id}): unknown component "${component.component}". Use one of: ${BASIC_COMPONENTS.join(", ")}`,
      );
      return;
    }
    if (!ID_RULE.test(component.id)) {
      problems.push(`components[${index}]: id "${component.id}" must look like a variable name (letters, digits, _; no hyphens)`);
      return;
    }
    out.push(component);
  });
  return out;
}

export interface ApplyResult {
  /** Surfaces that changed, ready to put in the timeline. */
  changed: SurfaceData[];
  problems: string[];
  summary: string[];
}

/** Applies A2UI v1.0 envelope messages for one agent. */
export function applyMessages(agentId: string, messages: unknown[]): ApplyResult {
  const all = load();
  const problems: string[] = [];
  const summary: string[] = [];
  const touched = new Map<string, Stored>();

  messages.forEach((message, index) => {
    if (!message || typeof message !== "object") {
      problems.push(`messages[${index}] must be an object`);
      return;
    }
    const m = message as Record<string, unknown>;
    const kinds = ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"].filter(
      (k) => k in m,
    );
    if (kinds.length !== 1) {
      problems.push(
        `messages[${index}] must have exactly one of createSurface, updateComponents, updateDataModel, deleteSurface`,
      );
      return;
    }
    const kind = kinds[0];
    const body = (m[kind] ?? {}) as Record<string, unknown>;
    const surfaceId = typeof body.surfaceId === "string" ? body.surfaceId : "";
    if (!surfaceId) {
      problems.push(`messages[${index}].${kind}.surfaceId is required`);
      return;
    }
    const k = key(agentId, surfaceId);
    const existing = touched.get(k) ?? all[k];

    if (kind === "createSurface") {
      const surface: Stored = {
        agentId,
        surfaceId,
        revision: (existing?.revision ?? 0) + 1,
        components: [],
        dataModel: body.dataModel ?? {},
        sendDataModel: body.sendDataModel === true,
        deleted: false,
        updatedAt: Date.now(),
      };
      if (body.components !== undefined) surface.components = checkComponents(body.components, problems);
      touched.set(k, surface);
      summary.push(`created ${surfaceId}${existing && !existing.deleted ? " (replaced the previous one)" : ""}`);
      return;
    }
    if (!existing || existing.deleted) {
      problems.push(`messages[${index}]: surface "${surfaceId}" does not exist; send createSurface first`);
      return;
    }
    const next: Stored = { ...existing, revision: existing.revision + 1, updatedAt: Date.now() };
    if (kind === "updateComponents") {
      const incoming = checkComponents(body.components, problems);
      const byId = new Map(next.components.map((c) => [c.id, c]));
      incoming.forEach((c) => byId.set(c.id, c));
      next.components = [...byId.values()];
      summary.push(`updated ${incoming.length} component(s) in ${surfaceId}`);
    } else if (kind === "updateDataModel") {
      if (!("value" in body)) {
        problems.push(`messages[${index}].updateDataModel.value is required (null deletes)`);
        return;
      }
      const at = typeof body.path === "string" ? body.path : "/";
      next.dataModel = setAt(next.dataModel, at, body.value);
      summary.push(`set data ${at} in ${surfaceId}`);
    } else {
      next.deleted = true;
      next.components = [];
      next.dataModel = {};
      summary.push(`deleted ${surfaceId}`);
    }
    touched.set(k, next);
  });

  const changed: SurfaceData[] = [];
  for (const [k, surface] of touched) {
    if (!surface.deleted && !surface.components.some((c) => c.id === "root")) {
      problems.push(`surface "${surface.surfaceId}" has no component with id "root" yet; it shows as empty until one arrives`);
    }
    const { agentId: _a, updatedAt: _u, ...data } = surface;
    const bytes = Buffer.byteLength(JSON.stringify(data));
    if (bytes > MAX_ROW_BYTES) {
      problems.push(`surface "${surface.surfaceId}" is ${Math.round(bytes / 1024)} KiB; the limit is 60 KiB. Not shown.`);
      continue;
    }
    all[k] = surface;
    changed.push(data);
  }
  if (touched.size) save();
  return { changed, problems, summary };
}
