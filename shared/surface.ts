import { z } from "zod";

/** Timeline row kind and contract version for one A2UI surface. */
export const SURFACE_KIND = "a2ui-surface";
export const SURFACE_VERSION = 1;

/** Name of the agent tool. Tool-call rows whose name contains it are hidden in the chat. */
export const TOOL_NAME = "a2ui_show";

/** Components of the A2UI v1.0 basic catalog that this renderer draws. */
export const BASIC_COMPONENTS = [
  "Text",
  "Image",
  "Icon",
  "Video",
  "AudioPlayer",
  "Row",
  "Column",
  "List",
  "Card",
  "Tabs",
  "Modal",
  "Divider",
  "Button",
  "TextField",
  "CheckBox",
  "ChoicePicker",
  "Slider",
  "DateTimeInput",
] as const;

export const CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

/** One A2UI component: `{ id, component, ...properties }`. Properties are checked by the renderer. */
export const componentSchema = z
  .object({ id: z.string(), component: z.string() })
  .catchall(z.unknown());
export type A2uiComponent = z.output<typeof componentSchema>;

/** Data of one `a2ui-surface` timeline row: the whole current state of the surface. */
export const surfaceSchema = z.object({
  surfaceId: z.string(),
  /** Increases on every change so the renderer can reset local input state. */
  revision: z.number(),
  components: z.array(componentSchema),
  dataModel: z.unknown(),
  sendDataModel: z.boolean(),
  deleted: z.boolean(),
});
export type SurfaceData = z.output<typeof surfaceSchema>;
