/**
 * Workspace shortcuts. Pure: the caller supplies the platform (default
 * "other"), keyboard input and persisted data. Store only overrides and
 * keep Mod portable; resolve it for display, matching and conflict checks.
 */
export type Platform = "mac" | "other";

/** Structural subset of KeyboardEvent, also usable outside the DOM. */
export interface KeyInput {
    key: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
    isComposing?: boolean;
}

export interface ShortcutDefinition {
    id: string;
    label: string;
    combo: string;
    description?: string;
}

export type ResolvedKeymap = Record<string, string>;

/** Platform-specific modifiers and a normalized key, ready to match. */
export type ParsedCombo = Required<Omit<KeyInput, "isComposing">>;

export interface SetKeyBindingOptions {
    platform?: Platform;
    /** Reject browser/system shortcuts by default. */
    rejectReserved?: boolean;
}

/** On failure, overrides contains a sanitized copy of the original bindings. */
export type SetKeyBindingResult =
    | { ok: true; overrides: ResolvedKeymap }
    | {
          ok: false;
          overrides: ResolvedKeymap;
          error: "reserved" | "invalid" | "conflict" | "unknown-id";
          conflicts?: string[];
      };

export const LAST_ACTIVE_TAB_COMBO = "Mod+Backslash";

/** Stable ids double as keys in the persisted overrides object. */
export const DEFAULT_SHORTCUTS: readonly ShortcutDefinition[] = [
    { id: "command-palette", label: "Command palette", combo: "Mod+Shift+P" },
    { id: "devtools", label: "Developer tools", combo: "Mod+Shift+I" },
    { id: "new-tab", label: "New tab", combo: "Mod+T" },
    { id: "close-tab", label: "Close tab", combo: "Mod+W" },
    { id: "reopen-tab", label: "Reopen closed tab", combo: "Mod+Shift+T" },
    { id: "last-active-tab", label: "Switch to last active tab", combo: LAST_ACTIVE_TAB_COMBO },
    { id: "find", label: "Find in page", combo: "Mod+F" },
    { id: "downloads", label: "Downloads", combo: "Mod+J" },
    { id: "vertical-tabs", label: "Toggle vertical tabs", combo: "Mod+Shift+E" },
    { id: "ai-chat", label: "AI chat", combo: "Mod+Shift+A" },
    { id: "settings", label: "Settings", combo: "Mod+Comma" },
    { id: "tab-search", label: "Search tabs", combo: "Mod+Shift+K" },
    { id: "back", label: "Back", combo: "Alt+ArrowLeft" },
    { id: "forward", label: "Forward", combo: "Alt+ArrowRight" },
    { id: "reload", label: "Reload", combo: "Mod+R" }
];

export const RESERVED_COMBOS: readonly string[] = ["Mod+Shift+R", "Mod+Q", "F5", "F11", "Mod+L"];

const defaults: ResolvedKeymap = Object.fromEntries(
    DEFAULT_SHORTCUTS.map(({ id, combo }) => [id, combo])
);

type Primary = "Ctrl" | "Meta" | "Alt" | "Mod";

interface PortableCombo {
    primary?: Primary;
    shift: boolean;
    key: string;
}

const primaryNames = new Map<string, Primary>([
    ["ctrl", "Ctrl"],
    ["control", "Ctrl"],
    ["meta", "Meta"],
    ["cmd", "Meta"],
    ["command", "Meta"],
    ["alt", "Alt"],
    ["option", "Alt"],
    ["mod", "Mod"]
]);

// The first spelling is the stored name. Other spellings include the values
// KeyboardEvent.key produces for printable punctuation and the space bar.
const keyNames = new Map<string, string>();
const textLabels = new Map<string, string>();
const macLabels = new Map<string, string>();

function registerKey(name: string, text = name, mac = text, ...aliases: string[]): void {
    for (const alias of [name, text, ...aliases]) keyNames.set(alias.toLowerCase(), name);
    textLabels.set(name, text);
    macLabels.set(name, mac);
}

registerKey("Escape", "Esc", "⎋");
registerKey("Enter", "Enter", "↩", "Return");
registerKey("Tab", "Tab", "⇥");
registerKey("Space", "Space", "Space", " ", "Spacebar");
registerKey("ArrowLeft", "Left", "←");
registerKey("ArrowRight", "Right", "→");
registerKey("ArrowUp", "Up", "↑");
registerKey("ArrowDown", "Down", "↓");
registerKey("Home", "Home", "↖");
registerKey("End", "End", "↘");
registerKey("PageUp", "PageUp", "⇞");
registerKey("PageDown", "PageDown", "⇟");
registerKey("Insert", "Insert", "Insert", "Ins");
registerKey("Delete", "Delete", "⌦", "Del");
registerKey("Backspace", "Backspace", "⌫");
registerKey("Comma", ",");
registerKey("Slash", "/");
registerKey("Period", ".");
registerKey("Minus", "-");
registerKey("Equal", "=");
registerKey("Backquote", "`");
registerKey("BracketLeft", "[");
registerKey("BracketRight", "]");
registerKey("Backslash", "\\");
registerKey("Semicolon", ";");
registerKey("Quote", "'");

function normalizeKey(raw: string): string | null {
    const key = raw.toLowerCase();
    if (/^[a-z0-9]$/.test(key)) return key;
    if (/^f(?:[1-9]|1\d|2[0-4])$/.test(key)) return key.toUpperCase();
    return keyNames.get(key) ?? null;
}

function parsePortable(raw: unknown): PortableCombo | null {
    if (typeof raw !== "string" || raw.length > 128) return null;
    const parts = raw.split("+");
    if (parts.length > 4) return null;
    const key = normalizeKey(parts.pop()?.trim() ?? "");
    if (!key) return null;
    const result: PortableCombo = { key, shift: false };
    for (const part of parts) {
        const name = part.trim().toLowerCase();
        if (name === "shift") {
            if (result.shift) return null;
            result.shift = true;
        } else {
            const primary = primaryNames.get(name);
            if (!primary || result.primary) return null;
            result.primary = primary;
        }
    }
    return result;
}

function resolvePrimary(primary: Primary | undefined, platform?: Platform): Primary | undefined {
    if (primary !== "Mod" || !platform) return primary;
    return platform === "mac" ? "Meta" : "Ctrl";
}

function canonical({ primary, shift, key }: PortableCombo, platform?: Platform): string {
    return [
        resolvePrimary(primary, platform),
        shift && "Shift",
        key.length === 1 ? key.toUpperCase() : key
    ]
        .filter(Boolean)
        .join("+");
}

/**
 * Parse a single chord: at most one primary (Ctrl, Meta, Alt or Mod), an
 * optional Shift in either modifier order, then exactly one key. Letters
 * are lowercase; named keys use the canonical spelling (e.g. ArrowLeft).
 * Invalid chords, including duplicate modifiers, produce null.
 */
export function parseCombo(raw: unknown, platform: Platform = "other"): ParsedCombo | null {
    const combo = parsePortable(raw);
    if (!combo) return null;
    const primary = resolvePrimary(combo.primary, platform);
    return {
        key: combo.key,
        ctrlKey: primary === "Ctrl",
        metaKey: primary === "Meta",
        altKey: primary === "Alt",
        shiftKey: combo.shift
    };
}

/** Display a shortcut in menu order. Invalid input produces an empty label. */
export function formatCombo(combo: string, platform: Platform = "other"): string {
    const parsed = parseCombo(combo, platform);
    if (!parsed) return "";
    const { ctrlKey, metaKey, altKey, shiftKey, key } = parsed;
    if (platform === "mac") {
        return [
            ctrlKey && "⌃",
            altKey && "⌥",
            shiftKey && "⇧",
            metaKey && "⌘",
            macLabels.get(key) ?? key.toUpperCase()
        ]
            .filter(Boolean)
            .join("");
    }
    return [
        ctrlKey && "Ctrl",
        metaKey && "Meta",
        altKey && "Alt",
        shiftKey && "Shift",
        textLabels.get(key) ?? key.toUpperCase()
    ]
        .filter(Boolean)
        .join("+");
}

/** Exact match against KeyboardEvent.key and all four modifiers; IME input never matches. */
export function matchShortcut(
    input: KeyInput,
    combo: string,
    platform: Platform = "other"
): boolean {
    if (typeof input?.key !== "string" || input.isComposing || input.key === "Process")
        return false;
    const parsed = parseCombo(combo, platform);
    return (
        !!parsed &&
        parsed.ctrlKey === (input.ctrlKey ?? false) &&
        parsed.metaKey === (input.metaKey ?? false) &&
        parsed.altKey === (input.altKey ?? false) &&
        parsed.shiftKey === (input.shiftKey ?? false) &&
        parsed.key === normalizeKey(input.key)
    );
}

/**
 * Read an overrides object or its JSON representation. Keep only own, known
 * ids with valid non-default chords, in definition order. An explicit Ctrl
 * or Meta differs from portable Mod even if it matches on this device.
 * Reserved and conflicting imports are retained: these depend on platform
 * and can be reviewed in settings. Malformed input yields an empty map.
 */
export function parseKeymap(raw: unknown): ResolvedKeymap {
    if (typeof raw === "string") {
        try {
            raw = JSON.parse(raw);
        } catch {
            return {};
        }
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const overrides: ResolvedKeymap = {};
    for (const { id, combo } of DEFAULT_SHORTCUTS) {
        if (!Object.prototype.hasOwnProperty.call(raw, id)) continue;
        const parsed = parsePortable((raw as Record<string, unknown>)[id]);
        if (!parsed) continue;
        const binding = canonical(parsed);
        if (binding !== combo) overrides[id] = binding;
    }
    return overrides;
}

/** Serialize only sanitized differences, even when given a fully resolved map. */
export function serializeKeymap(overrides: unknown): string {
    return JSON.stringify(parseKeymap(overrides));
}

/** Merge overrides over defaults, leaving Mod portable until the point of use. */
export function resolveKeymap(overrides: unknown): ResolvedKeymap {
    return { ...defaults, ...parseKeymap(overrides) };
}

/** Remove just this override. The caller's object is never mutated. */
export function resetKeyBinding(overrides: unknown, id: string): ResolvedKeymap {
    const next = parseKeymap(overrides);
    if (typeof id === "string") delete next[id];
    return next;
}

/**
 * Group ids by actual key and modifiers on this platform, in encounter order.
 * Inspects precisely the supplied map, skipping invalid entries. Pass the
 * result of resolveKeymap to include inherited defaults in the comparison.
 */
export function detectConflicts(keymap: ResolvedKeymap, platform: Platform = "other"): string[][] {
    if (!keymap || typeof keymap !== "object" || Array.isArray(keymap)) return [];
    const groups = new Map<string, string[]>();
    for (const [id, combo] of Object.entries(keymap)) {
        const parsed = parsePortable(combo);
        if (!parsed) continue;
        const key = canonical(parsed, platform);
        const group = groups.get(key);
        if (group) group.push(id);
        else groups.set(key, [id]);
    }
    return Array.from(groups.values()).filter((group) => group.length > 1);
}

/**
 * Validate a proposed change against reserved chords and all other active
 * bindings. An unrelated conflict already present in imported data does not
 * block the edit. Setting a command back to its default drops its override.
 */
export function setKeyBinding(
    overrides: unknown,
    id: string,
    combo: unknown,
    { platform = "other", rejectReserved = true }: SetKeyBindingOptions = {}
): SetKeyBindingResult {
    const next = parseKeymap(overrides);
    if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(defaults, id)) {
        return { ok: false, overrides: next, error: "unknown-id" };
    }
    const parsed = parsePortable(combo);
    if (!parsed) return { ok: false, overrides: next, error: "invalid" };
    const target = canonical(parsed, platform);
    if (
        rejectReserved &&
        RESERVED_COMBOS.some((reserved) => {
            const chord = parsePortable(reserved);
            return chord && canonical(chord, platform) === target;
        })
    ) {
        return { ok: false, overrides: next, error: "reserved" };
    }
    const binding = canonical(parsed);
    const proposed = { ...defaults, ...next, [id]: binding };
    const group = detectConflicts(proposed, platform).find((ids) => ids.includes(id));
    if (group) {
        return {
            ok: false,
            overrides: next,
            error: "conflict",
            conflicts: group.filter((other) => other !== id)
        };
    }
    if (binding === defaults[id]) delete next[id];
    else next[id] = binding;
    return { ok: true, overrides: next };
}
