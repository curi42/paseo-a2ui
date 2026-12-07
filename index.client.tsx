import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SurfaceView } from "./client/surface";
import { SURFACE_KIND, SURFACE_VERSION, TOOL_NAME, surfaceSchema } from "./shared/surface";

export default function contribute(client: PluginClientContext) {
  const removeRenderer = client.addTimelineRenderer({
    kind: SURFACE_KIND,
    version: SURFACE_VERSION,
    schema: surfaceSchema,
    Component: SurfaceView,
  });

  // The surface row already shows the result; hide the raw tool call unless it failed.
  const removeTransformer = client.addTimelineTransformer({
    id: "hide-a2ui-tool-call",
    query: { itemType: "tool_call" },
    transform({ item }) {
      if (!item.name.includes(TOOL_NAME) || item.status === "failed") return undefined;
      return { items: [] };
    },
  });

  return () => {
    removeRenderer();
    removeTransformer();
  };
}
