import { type PluginTimelineItemProps, usePaseo } from "@getpaseo/plugin/client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Image, Pressable, ScrollView, Text, TextInput, View, type ImageStyle, type ViewStyle } from "react-native";
import { getAt, setAt } from "../shared/pointer";
import type { A2uiComponent, SurfaceData } from "../shared/surface";
import { openExternal } from "./web";
import {
  asNumber,
  asText,
  boundPath,
  iconGlyph,
  inlineMarkdown,
  resolve,
  resolveContext,
  safeMediaUrl,
  type Scope,
} from "./values";

type Theme = PluginTimelineItemProps["theme"];
type SendState = { componentId: string; state: "sending" | "sent" | "failed"; error?: string } | null;

interface Ctx {
  theme: Theme;
  compact: boolean;
  byId: Map<string, A2uiComponent>;
  model: unknown;
  write(pointer: string, value: unknown): void;
  act(component: A2uiComponent, scope: Scope): void;
  sendState: SendState;
}

const SurfaceContext = createContext<Ctx | null>(null);
const ButtonTone = createContext<{ primary: boolean; link: boolean }>({ primary: false, link: false });
function ButtonText({ primary, link, children }: { primary: boolean; link: boolean; children: ReactNode }) {
  return <ButtonTone.Provider value={{ primary, link }}>{children}</ButtonTone.Provider>;
}

const MAX_DEPTH = 24;

function useCtx(): Ctx {
  const ctx = useContext(SurfaceContext);
  if (!ctx) throw new Error("A2UI surface context missing");
  return ctx;
}

const JUSTIFY: Record<string, ViewStyle["justifyContent"]> = {
  start: "flex-start", center: "center", end: "flex-end", spaceBetween: "space-between",
  spaceAround: "space-around", spaceEvenly: "space-evenly", stretch: "space-between",
};
const ALIGN: Record<string, ViewStyle["alignItems"]> = {
  start: "flex-start", center: "center", end: "flex-end", stretch: "stretch",
};

function weightStyle(c: A2uiComponent): ViewStyle {
  return typeof c.weight === "number" && c.weight > 0 ? { flexGrow: c.weight, flexShrink: 1, flexBasis: 0 } : {};
}

/** Expands a ChildList into [componentId, scope] pairs. */
function childrenOf(list: unknown, scope: Scope): Array<[string, Scope, string]> {
  if (Array.isArray(list)) return list.filter((x): x is string => typeof x === "string").map((id) => [id, scope, id]);
  if (list && typeof list === "object") {
    const t = list as Record<string, unknown>;
    const tpl = t.componentId ?? t["@componentId"];
    const raw = t.path ?? t["@path"];
    if (typeof tpl !== "string" || typeof raw !== "string") return [];
    const pointer = raw.startsWith("/") ? raw : `${scope.base || ""}/${raw}`;
    const items = getAt(scope.model, pointer);
    if (Array.isArray(items)) {
      return items.map((_, i) => [tpl, { model: scope.model, base: `${pointer}/${i}` }, `${tpl}#${i}`]);
    }
    if (items && typeof items === "object") {
      return Object.keys(items).map((k) => [tpl, { model: scope.model, base: `${pointer}/${k}` }, `${tpl}#${k}`]);
    }
  }
  return [];
}

function Rich({ text, style }: { text: string; style: object }) {
  return (
    <Text style={style}>
      {inlineMarkdown(text).map((part, i) => (
        <Text key={i} style={{ fontWeight: part.bold ? "700" : undefined, fontStyle: part.italic ? "italic" : undefined }}>
          {part.text}
        </Text>
      ))}
    </Text>
  );
}

function Label({ text }: { text: string }) {
  const { theme } = useCtx();
  if (!text) return null;
  return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, marginBottom: 4 }}>{text}</Text>;
}

function Node({ id, scope, depth }: { id: string; scope: Scope; depth: number }): ReactNode {
  const ctx = useCtx();
  const c = ctx.byId.get(id);
  if (!c || depth > MAX_DEPTH) return null;
  const tone = useContext(ButtonTone);
  const { theme } = ctx;
  const fg = tone.primary ? theme.colors.accentForeground : tone.link ? theme.colors.accent : theme.colors.foreground;
  const scoped = { model: ctx.model, base: scope.base };
  const kids = (list: unknown) =>
    childrenOf(list, scoped).map(([childId, childScope, key]) => (
      <Node key={key} id={childId} scope={childScope} depth={depth + 1} />
    ));
  const one = (childId: unknown) =>
    typeof childId === "string" ? <Node id={childId} scope={scoped} depth={depth + 1} /> : null;

  switch (c.component) {
    case "Text": {
      const variant = String(c.variant ?? "body");
      const size = { h1: 24, h2: 20, h3: 17, h4: 16, h5: 15, caption: 12 }[variant] ?? 15;
      return (
        <Rich
          text={asText(c.text, scoped)}
          style={{
            color: variant === "caption" && !tone.primary ? theme.colors.foregroundMuted : fg,
            fontSize: size,
            lineHeight: Math.round(size * 1.4),
            fontWeight: variant.startsWith("h") ? "700" : "400",
            ...weightStyle(c),
          }}
        />
      );
    }
    case "Image": {
      const url = safeMediaUrl(asText(c.url, scoped));
      if (!url) return null;
      const variant = String(c.variant ?? "mediumFeature");
      const box: Record<string, ImageStyle> = {
        icon: { width: 24, height: 24 },
        avatar: { width: 40, height: 40, borderRadius: 20 },
        smallFeature: { width: 100, height: 100 },
        mediumFeature: { width: "100%", maxWidth: 300, aspectRatio: 4 / 3 },
        largeFeature: { width: "100%", maxHeight: 400, aspectRatio: 16 / 9 },
        header: { width: "100%", height: 200 },
      };
      const fit = { cover: "cover", contain: "contain", fill: "stretch", none: "center", scaleDown: "contain" }[
        String(c.fit ?? (variant === "header" ? "cover" : "contain"))
      ] as "cover" | "contain" | "stretch" | "center";
      return (
        <Image
          source={{ uri: url }}
          resizeMode={fit}
          accessibilityLabel={asText(c.description, scoped) || undefined}
          style={[{ borderRadius: 8 }, box[variant] ?? box.mediumFeature, weightStyle(c) as ImageStyle]}
        />
      );
    }
    case "Icon":
      return <Text style={{ color: fg, fontSize: 18 }}>{iconGlyph(asText(c.name, scoped))}</Text>;
    case "Video":
    case "AudioPlayer": {
      const url = safeMediaUrl(asText(c.url, scoped));
      if (!url) return null;
      return (
        <Pressable
          accessibilityRole="link"
          onPress={() => void openExternal(url)}
          style={{ padding: 10, borderRadius: 8, backgroundColor: theme.colors.surface2 }}
        >
          <Text style={{ color: fg }}>
            {c.component === "Video" ? "▶ 동영상 열기" : "♪ 오디오 열기"}
            {asText(c.description, scoped) ? ` · ${asText(c.description, scoped)}` : ""}
          </Text>
        </Pressable>
      );
    }
    case "Row":
    case "Column": {
      const row = c.component === "Row";
      return (
        <View
          style={{
            flexDirection: row ? "row" : "column",
            flexWrap: row && ctx.compact ? "wrap" : "nowrap",
            gap: row ? 8 : 10,
            justifyContent: JUSTIFY[String(c.justify ?? "start")] ?? "flex-start",
            alignItems: ALIGN[String(c.align ?? (row ? "center" : "stretch"))] ?? "stretch",
            ...weightStyle(c),
          }}
        >
          {kids(c.children)}
        </View>
      );
    }
    case "List": {
      const horizontal = c.direction === "horizontal";
      return (
        <ScrollView
          horizontal={horizontal}
          showsHorizontalScrollIndicator={false}
          style={{ maxHeight: horizontal ? undefined : 420, ...weightStyle(c) }}
          contentContainerStyle={{ gap: 8, flexDirection: horizontal ? "row" : "column" }}
        >
          {kids(c.children)}
        </ScrollView>
      );
    }
    case "Card":
      return (
        <View
          style={{
            backgroundColor: theme.colors.surface2,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: ctx.compact ? 12 : 16,
            ...weightStyle(c),
          }}
        >
          {one(c.child)}
        </View>
      );
    case "Divider":
      return c.axis === "vertical" ? (
        <View style={{ width: 1, alignSelf: "stretch", backgroundColor: theme.colors.border }} />
      ) : (
        <View style={{ height: 1, alignSelf: "stretch", backgroundColor: theme.colors.border, marginVertical: 4 }} />
      );
    case "Tabs":
      return <Tabs c={c} scope={scoped} depth={depth} />;
    case "Modal":
      return <Modal c={c} scope={scoped} depth={depth} />;
    case "Button":
      return <Button c={c} scope={scoped} depth={depth} />;
    case "TextField":
      return <Field c={c} scope={scoped} />;
    case "CheckBox":
      return <CheckBox c={c} scope={scoped} />;
    case "ChoicePicker":
      return <Choices c={c} scope={scoped} />;
    case "Slider":
      return <Slider c={c} scope={scoped} />;
    case "DateTimeInput":
      return <DateTime c={c} scope={scoped} />;
    default:
      return null;
  }
}

type Part = { c: A2uiComponent; scope: Scope; depth?: number };

function Tabs({ c, scope, depth = 0 }: Part) {
  const { theme } = useCtx();
  const [index, setIndex] = useState(0);
  const tabs = Array.isArray(c.tabs) ? (c.tabs as Array<{ title?: unknown; child?: unknown }>) : [];
  const current = tabs[Math.min(index, tabs.length - 1)];
  return (
    <View style={{ gap: 10, ...weightStyle(c) }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", borderBottomWidth: 1, borderColor: theme.colors.border }}>
        {tabs.map((tab, i) => (
          <Pressable
            key={i}
            accessibilityRole="tab"
            accessibilityState={{ selected: i === index }}
            onPress={() => setIndex(i)}
            style={{
              paddingVertical: 8,
              paddingHorizontal: 12,
              borderBottomWidth: 2,
              borderColor: i === index ? theme.colors.accent : "transparent",
            }}
          >
            <Text style={{ color: i === index ? theme.colors.foreground : theme.colors.foregroundMuted, fontWeight: i === index ? "700" : "400" }}>
              {asText(tab.title, scope)}
            </Text>
          </Pressable>
        ))}
      </View>
      {typeof current?.child === "string" ? <Node id={current.child} scope={scope} depth={depth + 1} /> : null}
    </View>
  );
}

function Modal({ c, scope, depth = 0 }: Part) {
  const { theme } = useCtx();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 8, ...weightStyle(c) }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}>
        <View pointerEvents="none">
          {typeof c.trigger === "string" ? <Node id={c.trigger} scope={scope} depth={depth + 1} /> : null}
        </View>
      </Pressable>
      {open ? (
        <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, padding: 12, gap: 8, backgroundColor: theme.colors.surface1 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={() => setOpen(false)} style={{ alignSelf: "flex-end" }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 16 }}>✕</Text>
          </Pressable>
          {typeof c.content === "string" ? <Node id={c.content} scope={scope} depth={depth + 1} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function Button({ c, scope, depth = 0 }: Part) {
  const ctx = useCtx();
  const { theme } = ctx;
  const variant = String(c.variant ?? "default");
  const mine = ctx.sendState?.componentId === c.id ? ctx.sendState : null;
  const busy = mine?.state === "sending";
  const fill =
    variant === "primary" ? theme.colors.accent : variant === "borderless" ? "transparent" : theme.colors.surface1;
  return (
    <View style={{ gap: 4, ...weightStyle(c) }}>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => ctx.act(c, scope)}
        style={({ pressed }) => ({
          backgroundColor: fill,
          borderWidth: variant === "default" ? 1 : 0,
          borderColor: theme.colors.border,
          borderRadius: 8,
          paddingVertical: variant === "borderless" ? 4 : 9,
          paddingHorizontal: variant === "borderless" ? 0 : 14,
          alignItems: "center",
          opacity: pressed || busy ? 0.6 : 1,
        })}
      >
        <ButtonText primary={variant === "primary"} link={variant === "borderless"}>
          {typeof c.child === "string" ? <Node id={c.child} scope={scope} depth={depth + 1} /> : null}
        </ButtonText>
      </Pressable>
      {mine ? (
        <Text style={{ fontSize: 12, color: mine.state === "failed" ? theme.colors.statusDanger : theme.colors.foregroundMuted }}>
          {mine.state === "sending" ? "보내는 중…" : mine.state === "sent" ? "보냈어요 ✓" : `보내지 못했어요: ${mine.error ?? ""}`}
        </Text>
      ) : null}
    </View>
  );
}

function inputStyle(theme: Theme) {
  return {
    color: theme.colors.foreground,
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 15,
  } as const;
}

function Field({ c, scope }: Part) {
  const ctx = useCtx();
  const pointer = boundPath(c.value, scope);
  const variant = String(c.variant ?? "shortText");
  const value = asText(c.value, scope);
  return (
    <View style={weightStyle(c)}>
      <Label text={asText(c.label, scope)} />
      <TextInput
        value={value}
        editable={pointer !== null}
        placeholder={asText(c.placeholder, scope)}
        placeholderTextColor={ctx.theme.colors.foregroundMuted}
        multiline={variant === "longText"}
        secureTextEntry={variant === "obscured"}
        keyboardType={variant === "number" ? "decimal-pad" : "default"}
        onChangeText={(text) => {
          if (!pointer) return;
          if (variant === "number") {
            const n = Number(text);
            ctx.write(pointer, text === "" ? "" : Number.isFinite(n) ? n : text);
          } else ctx.write(pointer, text);
        }}
        style={{ ...inputStyle(ctx.theme), minHeight: variant === "longText" ? 80 : undefined, textAlignVertical: "top" }}
      />
    </View>
  );
}

function Box({ checked, round }: { checked: boolean; round?: boolean }) {
  const { theme } = useCtx();
  return (
    <View
      style={{
        width: 20,
        height: 20,
        borderRadius: round ? 10 : 4,
        borderWidth: 2,
        borderColor: checked ? theme.colors.accent : theme.colors.foregroundMuted,
        backgroundColor: checked ? theme.colors.accent : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {checked ? <Text style={{ color: theme.colors.accentForeground, fontSize: 12, fontWeight: "700" }}>{round ? "●" : "✓"}</Text> : null}
    </View>
  );
}

function CheckBox({ c, scope }: Part) {
  const ctx = useCtx();
  const pointer = boundPath(c.value, scope);
  const checked = resolve(c.value, scope) === true;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => pointer && ctx.write(pointer, !checked)}
      style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4, ...weightStyle(c) }}
    >
      <Box checked={checked} />
      <Text style={{ color: ctx.theme.colors.foreground, fontSize: 15, flexShrink: 1 }}>{asText(c.label, scope)}</Text>
    </Pressable>
  );
}

function Choices({ c, scope }: Part) {
  const ctx = useCtx();
  const { theme } = ctx;
  const pointer = boundPath(c.value, scope);
  const raw = resolve(c.value, scope);
  const selected = Array.isArray(raw) ? raw.map(String) : typeof raw === "string" && raw ? [raw] : [];
  const single = c.variant === "mutuallyExclusive";
  const chips = c.displayStyle === "chips";
  const [filter, setFilter] = useState("");
  const options = (Array.isArray(c.options) ? (c.options as Array<{ label?: unknown; value?: unknown }>) : [])
    .map((o) => ({ label: asText(o.label, scope), value: String(resolve(o.value, scope) ?? "") }))
    .filter((o) => !filter || o.label.toLowerCase().includes(filter.toLowerCase()));
  const toggle = (value: string) => {
    if (!pointer) return;
    const on = selected.includes(value);
    const next = single ? (on ? [] : [value]) : on ? selected.filter((v) => v !== value) : [...selected, value];
    ctx.write(pointer, next);
  };
  return (
    <View style={{ gap: 6, ...weightStyle(c) }}>
      <Label text={asText(c.label, scope)} />
      {c.filterable === true ? (
        <TextInput value={filter} onChangeText={setFilter} placeholder="검색" placeholderTextColor={theme.colors.foregroundMuted} style={inputStyle(theme)} />
      ) : null}
      <View style={{ flexDirection: chips ? "row" : "column", flexWrap: "wrap", gap: chips ? 8 : 4 }}>
        {options.map((o) => {
          const on = selected.includes(o.value);
          return chips ? (
            <Pressable
              key={o.value}
              accessibilityRole={single ? "radio" : "checkbox"}
              accessibilityState={{ checked: on }}
              onPress={() => toggle(o.value)}
              style={{
                paddingVertical: 6,
                paddingHorizontal: 12,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: on ? theme.colors.accent : theme.colors.border,
                backgroundColor: on ? theme.colors.accent : theme.colors.surface1,
              }}
            >
              <Text style={{ color: on ? theme.colors.accentForeground : theme.colors.foreground, fontSize: 14 }}>{o.label}</Text>
            </Pressable>
          ) : (
            <Pressable
              key={o.value}
              accessibilityRole={single ? "radio" : "checkbox"}
              accessibilityState={{ checked: on }}
              onPress={() => toggle(o.value)}
              style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 }}
            >
              <Box checked={on} round={single} />
              <Text style={{ color: theme.colors.foreground, fontSize: 15, flexShrink: 1 }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Slider({ c, scope }: Part) {
  const ctx = useCtx();
  const { theme } = ctx;
  const pointer = boundPath(c.value, scope);
  const min = asNumber(c.min, scope, 0);
  const max = asNumber(c.max, scope, 100);
  const steps = typeof c.steps === "number" && c.steps > 0 ? c.steps : 0;
  const step = steps ? (max - min) / steps : Math.abs(max - min) <= 10 ? (max - min) / 20 : 1;
  const value = Math.min(max, Math.max(min, asNumber(c.value, scope, min)));
  const [width, setWidth] = useState(0);
  const snap = (v: number) => {
    const clamped = Math.min(max, Math.max(min, v));
    const snapped = step > 0 ? min + Math.round((clamped - min) / step) * step : clamped;
    return Math.round(snapped * 1000) / 1000;
  };
  const set = (v: number) => pointer && ctx.write(pointer, snap(v));
  const ratio = max > min ? (value - min) / (max - min) : 0;
  const stepButton = (label: string, delta: number) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={delta < 0 ? "줄이기" : "늘리기"}
      onPress={() => set(value + delta)}
      style={{ width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: theme.colors.border, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface1 }}
    >
      <Text style={{ color: theme.colors.foreground, fontSize: 16 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 6, ...weightStyle(c) }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Label text={asText(c.label, scope)} />
        <Text style={{ color: theme.colors.foreground, fontSize: 14, fontVariant: ["tabular-nums"] }}>{value}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        {stepButton("−", -(step || 1))}
        <Pressable
          accessibilityRole="adjustable"
          accessibilityValue={{ min, max, now: value }}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onPress={(e) => width > 0 && set(min + (e.nativeEvent.locationX / width) * (max - min))}
          style={{ flex: 1, height: 28, justifyContent: "center" }}
        >
          <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.colors.surface1, borderWidth: 1, borderColor: theme.colors.border }}>
            <View style={{ width: `${ratio * 100}%`, height: "100%", borderRadius: 3, backgroundColor: theme.colors.accent }} />
          </View>
        </Pressable>
        {stepButton("+", step || 1)}
      </View>
    </View>
  );
}

function DateTime({ c, scope }: Part) {
  const ctx = useCtx();
  const pointer = boundPath(c.value, scope);
  const date = c.enableDate !== false;
  const time = c.enableTime === true;
  const placeholder = date && time ? "2026-12-31T09:00" : time ? "09:00" : "2026-12-31";
  return (
    <View style={weightStyle(c)}>
      <Label text={asText(c.label, scope)} />
      <TextInput
        value={asText(c.value, scope)}
        editable={pointer !== null}
        placeholder={placeholder}
        placeholderTextColor={ctx.theme.colors.foregroundMuted}
        autoCapitalize="none"
        onChangeText={(text) => pointer && ctx.write(pointer, text)}
        style={inputStyle(ctx.theme)}
      />
    </View>
  );
}

export function SurfaceView({ agentId, item, theme, layout }: PluginTimelineItemProps<SurfaceData>) {
  const data = item.data;
  const paseo = usePaseo();
  const [model, setModel] = useState<unknown>(data.dataModel);
  const [sendState, setSendState] = useState<SendState>(null);

  // The agent changed the surface: take its data model as the new starting point.
  useEffect(() => {
    setModel(data.dataModel);
  }, [data.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  const write = useCallback((pointer: string, value: unknown) => setModel((m: unknown) => setAt(m, pointer, value)), []);

  const act = useCallback(
    async (component: A2uiComponent, scope: Scope) => {
      const action = (component.action ?? {}) as Record<string, unknown>;
      const call = action.functionCall as Record<string, unknown> | undefined;
      if (call && call["@call"] === "openUrl") {
        const url = safeMediaUrl(asText((call.args as Record<string, unknown> | undefined)?.url, scope));
        if (url) await openExternal(url);
        return;
      }
      const event = action.event as Record<string, unknown> | undefined;
      if (!event || typeof event.name !== "string") return;
      const userMessage = asText(event.userMessage, scope);
      const payload: Record<string, unknown> = {
        version: "1.0",
        action: {
          name: event.name,
          surfaceId: data.surfaceId,
          sourceComponentId: component.id,
          timestamp: new Date().toISOString(),
          ...(userMessage ? { userMessage } : {}),
          context: resolveContext(event.context, scope),
        },
      };
      if (data.sendDataModel) payload.dataModel = scope.model;
      const text = `${userMessage || `[${event.name}]`}\n\n<a2ui-action>${JSON.stringify(payload)}</a2ui-action>`;
      setSendState({ componentId: component.id, state: "sending" });
      try {
        await paseo.agents.ref(agentId).send(text);
        setSendState({ componentId: component.id, state: "sent" });
      } catch (error) {
        setSendState({ componentId: component.id, state: "failed", error: error instanceof Error ? error.message : String(error) });
      }
    },
    [agentId, data.surfaceId, data.sendDataModel, paseo],
  );

  const ctx = useMemo<Ctx>(
    () => ({
      theme,
      compact: layout.compact,
      byId: new Map(data.components.map((c) => [c.id, c])),
      model,
      write,
      act: (c, s) => void act(c, s),
      sendState,
    }),
    [theme, layout.compact, data.components, model, write, act, sendState],
  );

  if (data.deleted) {
    return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, paddingVertical: 4 }}>(닫힌 화면)</Text>;
  }
  return (
    <SurfaceContext.Provider value={ctx}>
      <View
        style={{
          marginVertical: 6,
          padding: layout.compact ? 12 : 14,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          gap: 10,
          maxWidth: 720,
        }}
      >
        {ctx.byId.has("root") ? (
          <Node id="root" scope={{ model, base: "" }} depth={0} />
        ) : (
          <Text style={{ color: theme.colors.foregroundMuted }}>화면을 만드는 중…</Text>
        )}
      </View>
    </SurfaceContext.Provider>
  );
}
