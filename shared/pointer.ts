/** JSON Pointer (RFC 6901) helpers shared by the daemon and the renderer. */

export function pointerTokens(path: string): string[] {
  if (!path || path === "/") return [];
  return path
    .replace(/^\//, "")
    .split("/")
    .map((token) => token.replace(/~1/g, "/").replace(/~0/g, "~"));
}

/** Joins a relative path onto a scope path; absolute paths ignore the scope. */
export function resolvePath(path: string, scope: string): string {
  if (path.startsWith("/")) return path;
  const base = scope.endsWith("/") ? scope.slice(0, -1) : scope;
  return `${base}/${path}`;
}

export function getAt(root: unknown, path: string): unknown {
  let node: unknown = root;
  for (const token of pointerTokens(path)) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[token];
  }
  return node;
}

/** Returns a copy of `root` with `value` at `path`. `null` deletes the key. */
export function setAt(root: unknown, path: string, value: unknown): unknown {
  const tokens = pointerTokens(path);
  if (tokens.length === 0) return value === null ? {} : value;
  const copy = (node: unknown, index: number): unknown => {
    const token = tokens[index];
    const isArray = Array.isArray(node);
    const container: Record<string, unknown> | unknown[] = isArray
      ? [...(node as unknown[])]
      : node !== null && typeof node === "object"
        ? { ...(node as Record<string, unknown>) }
        : /^\d+$/.test(token)
          ? []
          : {};
    const target = container as Record<string, unknown>;
    if (index === tokens.length - 1) {
      if (value === null) {
        if (Array.isArray(container)) container.splice(Number(token), 1);
        else delete target[token];
      } else {
        target[token] = value;
      }
    } else {
      target[token] = copy(target[token], index + 1);
    }
    return container;
  };
  return copy(root, 0);
}
