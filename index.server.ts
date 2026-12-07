import { defineAgentTool, type PluginServerContext } from "@getpaseo/plugin/server";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
import { z } from "zod";
import { applyMessages } from "./server/surfaces";
import { CATALOG_ID, SURFACE_KIND, SURFACE_VERSION, TOOL_NAME } from "./shared/surface";

const GUIDE = `Show interactive UI (A2UI v1.0, basic catalog) inline in the user's Paseo chat.
Use it only when the user asks for UI, or when a small form, choice, checklist, card or dashboard
is clearly easier than plain text (collecting several values, picking options, confirming).
Otherwise answer in text. Keep surfaces small and focused.

Input: { "messages": [ ...A2UI messages... ] }. Each message has exactly one key:
- createSurface: { surfaceId, sendDataModel?: true, dataModel?: {...}, components?: [...] }
- updateComponents: { surfaceId, components: [...] }  (adds or replaces by id)
- updateDataModel: { surfaceId, path?: "/json/pointer", value }  (null deletes)
- deleteSurface: { surfaceId }
Reusing a surfaceId updates that card in place. Use a new surfaceId for a new card.
"version" and "catalogId" may be omitted (catalog: ${CATALOG_ID}).

Components are a flat list; one must have id "root". ids: letters/digits/_ only (no hyphens).
Children reference ids: "child": "id", "children": ["a","b"] or a template
{ "componentId": "row_tpl", "path": "/items" } (paths inside the template are relative, e.g. "name").
Dynamic values: a literal, or { "@path": "/pointer" } bound to the data model.
- Text { text, variant?: body|caption|h1|h2|h3 }  (text supports **bold** and *italic*)
- Image { url, variant?: icon|avatar|smallFeature|mediumFeature|largeFeature|header, fit? }
- Icon { name }  (e.g. check, close, add, star, info, warning, favorite, search, calendarToday)
- Row/Column { children, justify?: start|center|end|spaceBetween|spaceAround|spaceEvenly, align?: start|center|end|stretch }
- List { children, direction?: vertical|horizontal }
- Card { child }   Divider { axis? }   Tabs { tabs: [{ title, child }] }   Modal { trigger, content }
- Button { child: <Text id>, variant?: default|primary|borderless,
           action: { event: { name, userMessage?, context?: { key: literal | {"@path"} } } } }
- TextField { label, value: {"@path"}, placeholder?, variant?: shortText|longText|number|obscured }
- CheckBox { label, value: {"@path"} }
- ChoicePicker { label?, options: [{ label, value }], value: {"@path"} (string array),
                 variant?: mutuallyExclusive|multipleSelection, displayStyle?: checkbox|chips }
- Slider { label?, min?, max, steps?, value: {"@path"} }  (steps = number of intervals: 0..100 by 5 → steps 20)
- DateTimeInput { label?, value: {"@path"} (ISO 8601), enableDate?, enableTime? }
Any component may set "weight" (flex share inside a Row/Column).
Bind inputs to the data model and pass them in the button's context, or set sendDataModel: true.

When the user presses a button you receive a message that starts with their userMessage and ends with
<a2ui-action>{ "action": { name, surfaceId, sourceComponentId, context }, "dataModel"? }</a2ui-action>.
Treat it as the user's answer; you can update or delete the surface afterwards.`;

const showUi = defineAgentTool({
  name: TOOL_NAME,
  title: "Show A2UI",
  description: GUIDE,
  input: z.object({
    messages: z
      .array(z.record(z.string(), z.unknown()))
      .min(1)
      .describe("A2UI v1.0 messages: createSurface, updateComponents, updateDataModel, deleteSurface"),
  }),
  async execute({ messages }, { agent, paseo }) {
    const result = applyMessages(agent.id, messages);
    for (const surface of result.changed) {
      await paseo.agents.ref(agent.id).timeline.append({
        type: "plugin",
        id: `surface-${surface.surfaceId}`,
        kind: SURFACE_KIND,
        version: SURFACE_VERSION,
        data: JSON.parse(JSON.stringify(surface)) as JsonValue,
      });
    }
    const lines = [
      result.summary.length ? `Shown: ${result.summary.join("; ")}.` : "Nothing was shown.",
      ...result.problems.map((p) => `Problem: ${p}`),
    ];
    if (result.changed.length) lines.push("The user sees it now; do not repeat its contents in text.");
    return { text: lines.join("\n"), isError: result.changed.length === 0 && result.problems.length > 0 };
  },
});

export default function contribute(server: PluginServerContext) {
  server.addHook("agent.open.before", async ({ request }) => {
    if (request.purpose === "history") return undefined;
    return { ...request, tools: [...request.tools, showUi] };
  });
  return () => {};
}
