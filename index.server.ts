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

const WHEN_TO_USE = `# Interactive cards in the Paseo chat (A2UI)
You have a tool named ${TOOL_NAME} (it may appear as mcp__paseo__${TOOL_NAME}; if it is listed as a deferred tool, load its schema first).
It shows buttons, choices and small forms as a card in this chat. When the user presses a button, their answer comes back to you as a message.
Use it in these cases, without being asked:
- You end a reply by asking the user to pick or confirm something (2-5 options, yes/no, "shall I go ahead?"). Write the reply in text as usual, then show the options as buttons with ${TOOL_NAME}. Keep the question in the text too.
- You need several values from the user at once (a short form), or a checklist they will tick.
- The user asks for buttons, a form, a card, choices or a dashboard.
Do not use it for explanations, long content, code, tables or charts, for a single open-ended question, or when the user cannot see this chat (for example when your replies are relayed to Telegram or another service).
Use the user's language on the card. Keep each card small: a title, at most a few inputs, and buttons.`;

export default function contribute(server: PluginServerContext) {
  server.addHook("agent.open.before", async ({ request }) => {
    if (request.purpose === "history") return undefined;
    return {
      ...request,
      tools: [...request.tools, showUi],
      appendSystemPrompt: [...(request.appendSystemPrompt ?? []), WHEN_TO_USE],
    };
  });
  return () => {};
}
