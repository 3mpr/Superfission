/**
 * Agent status / approval copy for the AI agent UI: short, calm,
 * terminal-style text (OpenCode-like) for the states the workspace loop in
 * `aiChatWorkspace.ts` reports through `status()` — without importing that
 * module. Pure and defensive: no DOM, storage, or imports; every export
 * accepts `unknown` junk and never throws.
 *
 * Mirrored workspace events (see `runAgentLoop` / `stop` there):
 * - "Loading models through Relay…"                    -> phase "loading-models"
 * - "Waiting for a response through Relay…" (round 0)  -> phase "waiting"
 * - "Working… (round N)" (later rounds)               -> phase "thinking"
 * - "Running <tool>…"                                  -> phase "tool" + toolName
 * - approval banner pending (`requestApproval`)       -> phase "approval"
 * - finished / stopped by the user                    -> phase "done" / "idle"
 * - any caught failure                                -> phase "error"
 *
 * Decisions where the shape left room:
 * - `round`/`maxRounds` are 1-based display numbers (the workspace loop is
 *   0-based internally and already displays `round + 1`). A finite round of
 *   0 clamps to 1; a max below the round clamps up to the round, so a label
 *   never reads "Round 5/3". Junk, negative, or non-number rounds produce
 *   no round label at all.
 * - `elapsedMs` (when it floors to at least 1 second) is appended to every
 *   phase as " · Elapsed 0:07"; junk/negative/sub-second values add nothing.
 * - `opts.jan` is accepted for call-site compatibility and reserved: it has
 *   no effect on the copy today (spinner and elapsed are driven by
 *   `elapsedMs` via `spinnerFrameAt` / `formatElapsed`).
 * - `shortenModelLabel` truncates in the middle (not the end) so both the
 *   provider/family prefix and the version suffix survive: 16 leading
 *   chars + "…" + 15 trailing chars = MAX_MODEL_LABEL_LENGTH code points.
 * - Approval copy is plain text only (the UI assigns `textContent`): all
 *   interpolated fields are single-line cleaned and capped first. For
 *   "sensitive"/"destructive" risks the tab-wide button reads "Always ask
 *   for this kind" — copy only signals that no tab-wide grant covers it;
 *   the UI keeps the same buttons and decides whether to disable it.
 */

export const SPINNER_FRAMES: readonly string[] = [
    "⠋",
    "⠙",
    "⠹",
    "⠸",
    "⠼",
    "⠴",
    "⠦",
    "⠧",
    "⠇",
    "⠏",
];

export const DEFAULT_SPINNER_FPS = 12;
export const MAX_MODEL_LABEL_LENGTH = 32;

const ELLIPSIS = "…";
const READY_TEXT = "Ready";
const MAX_TOOL_NAME_LENGTH = 32;
const MAX_SUMMARY_LENGTH = 200;
const MAX_HOST_LENGTH = 80;
const MAX_TARGET_LENGTH = 160;
const DEFAULT_SPINNER_FPS_MIN = 1;
const DEFAULT_SPINNER_FPS_MAX = 60;

export type AgentPhase =
    | "idle"
    | "loading-models"
    | "waiting"
    | "thinking"
    | "tool"
    | "approval"
    | "done"
    | "error";

/**
 * One agent-status event. `phase` is required in the type; at runtime a
 * missing/unknown phase (or a non-object activity) is treated as "idle".
 * `round`/`maxRounds` are 1-based display numbers (see module header).
 */
export interface AgentActivity {
    phase: AgentPhase;
    toolName?: string;
    round?: number;
    maxRounds?: number;
    elapsedMs?: number;
}

export type AgentStatusTone = "idle" | "busy" | "error" | "success";

export interface FormattedAgentStatus {
    text: string;
    busy: boolean;
    tone: AgentStatusTone;
}

export interface FormatAgentStatusOptions {
    /**
     * Reserved compatibility flag; currently ignored so the copy stays
     * identical with or without it. Never throws, whatever `opts` holds.
     */
    jan?: boolean;
}

export type AgentApprovalRisk = "standard" | "sensitive" | "destructive";

export interface ApprovalCopyInput {
    summary?: unknown;
    host?: unknown;
    target?: unknown;
    toolName?: unknown;
    risk?: unknown;
}

export interface AgentApprovalCopy {
    title: string;
    body: string;
    allowOnce: string;
    allowTab: string;
    deny: string;
    riskLabel: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

// Single-line cleaning (mirrors notes.ts): control characters become
// spaces, whitespace runs collapse, ends trim, then the result is capped
// at `maxLength` code points (trailing space from the cut trimmed).
// Non-string input yields "".
function cleanSingleLine(value: unknown, maxLength: number): string {
    if (typeof value !== "string") return "";
    const cleaned = value
        .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const chars = [...cleaned];
    if (chars.length <= maxLength) return cleaned;
    return chars.slice(0, maxLength).join("").trimEnd();
}

// Tool names are single tokens ("navigate", "click", …): keep the first
// whitespace-separated token, capped. Junk/missing yields "".
function sanitizeToolName(value: unknown): string {
    const cleaned = cleanSingleLine(value, MAX_TOOL_NAME_LENGTH);
    if (!cleaned) return "";
    return cleaned.split(" ")[0] ?? "";
}

// Junk, negative, and non-finite durations are 0 (never a throw).
function sanitizeElapsedMs(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function sanitizeRound(value: unknown): number | null {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
    return Math.max(1, Math.floor(value));
}

function sanitizeMaxRounds(value: unknown): number | null {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 1) return null;
    return Math.floor(value);
}

function pad2(value: number): string {
    return String(value).padStart(2, "0");
}

/**
 * Format a duration as "0:07" / "12:34" / "1:02:03": seconds always two
 * digits, minutes two digits only once hours appear, hours unpadded.
 * Sub-second remainders floor away; negatives and junk clamp to "0:00".
 */
export function formatElapsed(ms: unknown): string {
    const totalSeconds = Math.floor(sanitizeElapsedMs(ms) / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
    return `${minutes}:${pad2(seconds)}`;
}

/**
 * Braille frame for a point in time: pure by-time index
 * `floor(elapsedMs * fps / 1000) % SPINNER_FRAMES.length`, so successive
 * frames advance (and wrap) with elapsed time alone — no internal state.
 * `fps` defaults to DEFAULT_SPINNER_FPS (12) and clamps to [1, 60];
 * junk/negative elapsed times and junk fps fall back (elapsed -> first
 * frame, fps -> default).
 */
export function spinnerFrameAt(elapsedMs: unknown, fps?: number): string {
    const fpsValue =
        typeof fps === "number" && Number.isFinite(fps) && fps > 0
            ? Math.min(DEFAULT_SPINNER_FPS_MAX, Math.max(DEFAULT_SPINNER_FPS_MIN, fps))
            : DEFAULT_SPINNER_FPS;
    const index = Math.floor((sanitizeElapsedMs(elapsedMs) * fpsValue) / 1000);
    if (!Number.isFinite(index) || index < 0) return SPINNER_FRAMES[0] ?? "";
    return SPINNER_FRAMES[index % SPINNER_FRAMES.length] ?? SPINNER_FRAMES[0] ?? "";
}

/**
 * "Round 2/10" when both numbers are usable, "Round 2" with a round only,
 * and "" for junk/negative rounds. A round of 0 clamps to round 1 and a
 * max below the round clamps up to it (see module header); maxRounds of
 * 0/junk/non-number simply means "no max".
 */
export function formatRoundLabel(round: unknown, max?: unknown): string {
    const roundValue = sanitizeRound(round);
    if (roundValue === null) return "";
    const maxValue = sanitizeMaxRounds(max);
    if (maxValue === null) return `Round ${roundValue}`;
    return `Round ${roundValue}/${Math.max(maxValue, roundValue)}`;
}

/**
 * Turn an agent activity into calm status copy. Phase copy:
 * idle/invalid -> "Ready" (idle, not busy); loading-models -> "Loading
 * models…"; waiting -> "Waiting for model…"; thinking/tool carry any round
 * label ("Round 2/10 · thinking", "Round 2/10 · running navigate");
 * approval -> "Approval needed…" (busy: the loop is blocked on the user);
 * done -> "Done" (success); error -> "Something went wrong" (error).
 * A valid `elapsedMs` of at least one second appends " · Elapsed 0:07".
 * Never throws; junk input yields the idle ready copy.
 */
export function formatAgentStatus(activity: unknown, opts?: FormatAgentStatusOptions): FormattedAgentStatus {
    void opts;
    try {
        if (!isRecord(activity)) return { text: READY_TEXT, busy: false, tone: "idle" };
        const phase =
            typeof activity.phase === "string"
                ? activity.phase.trim().toLowerCase().replace(/[_\s]+/g, "-")
                : "";
        const toolName = sanitizeToolName(activity.toolName);
        const roundLabel = formatRoundLabel(activity.round, activity.maxRounds);
        const elapsedMs = sanitizeElapsedMs(activity.elapsedMs);
        const suffix = Math.floor(elapsedMs / 1000) >= 1 ? ` · Elapsed ${formatElapsed(elapsedMs)}` : "";
        let text: string;
        let busy: boolean;
        let tone: AgentStatusTone;
        switch (phase) {
            case "loading-models":
                text = `Loading models${ELLIPSIS}`;
                busy = true;
                tone = "busy";
                break;
            case "waiting":
                text = `Waiting for model${ELLIPSIS}`;
                busy = true;
                tone = "busy";
                break;
            case "thinking":
                text = roundLabel ? `${roundLabel} · thinking` : `Thinking${ELLIPSIS}`;
                busy = true;
                tone = "busy";
                break;
            case "tool":
                text = toolName
                    ? roundLabel
                        ? `${roundLabel} · running ${toolName}`
                        : `Running ${toolName}${ELLIPSIS}`
                    : roundLabel
                      ? `${roundLabel} · running tool${ELLIPSIS}`
                      : `Running tool${ELLIPSIS}`;
                busy = true;
                tone = "busy";
                break;
            case "approval": {
                const parts = [roundLabel, "Approval needed", toolName].filter(Boolean);
                text = parts.join(" · ");
                busy = true;
                tone = "busy";
                break;
            }
            case "done":
                text = "Done";
                busy = false;
                tone = "success";
                break;
            case "error":
                text = "Something went wrong";
                busy = false;
                tone = "error";
                break;
            default:
                text = READY_TEXT;
                busy = false;
                tone = "idle";
                break;
        }
        return { text: `${text}${suffix}`, busy, tone };
    } catch {
        return { text: READY_TEXT, busy: false, tone: "idle" };
    }
}

/**
 * Short printable model label: trimmed and whitespace-collapsed, then
 * capped at MAX_MODEL_LABEL_LENGTH (32) code points by middle truncation
 * (16 leading chars + "…" + 15 trailing chars), preserving both ends.
 * Empty/junk/non-string input yields "No model".
 */
export function shortenModelLabel(model: unknown): string {
    const cleaned = cleanSingleLine(model, Number.POSITIVE_INFINITY);
    if (!cleaned) return "No model";
    const chars = [...cleaned];
    if (chars.length <= MAX_MODEL_LABEL_LENGTH) return cleaned;
    const headLength = Math.ceil((MAX_MODEL_LABEL_LENGTH - 1) / 2);
    const tailLength = MAX_MODEL_LABEL_LENGTH - 1 - headLength;
    return `${chars.slice(0, headLength).join("")}${ELLIPSIS}${chars.slice(-tailLength).join("")}`;
}

function sanitizeRisk(value: unknown): AgentApprovalRisk {
    if (typeof value !== "string") return "standard";
    const risk = value.trim().toLowerCase();
    return risk === "sensitive" || risk === "destructive" ? risk : "standard";
}

const APPROVAL_WHY: Record<AgentApprovalRisk, string> = {
    standard:
        "This needs your approval before it runs. Allow once for just this action, or for this tab.",
    sensitive:
        "This touches something sensitive, so it always needs your approval. Allow once for just this action.",
    destructive:
        "This could delete or change something permanently, so it always needs your approval. Allow once for just this action.",
};

const APPROVAL_RISK_LABEL: Record<AgentApprovalRisk, string> = {
    standard: "Standard risk",
    sensitive: "Sensitive risk",
    destructive: "Destructive risk",
};

function approvalCopyFromParts(parts: {
    summary: string;
    host: string;
    target: string;
    toolName: string;
    risk: AgentApprovalRisk;
}): AgentApprovalCopy {
    const where = [parts.host, parts.target].filter(Boolean).join(" — ");
    let headline = parts.summary;
    if (!headline) {
        if (parts.toolName && where) headline = `${parts.toolName} on ${where}`;
        else if (parts.toolName) headline = parts.toolName;
        else if (where) headline = where;
        else headline = "This action";
    }
    const headlineSentence = /[.!?]$/.test(headline) ? headline : `${headline}.`;
    return {
        title: "Approval needed",
        body: `${headlineSentence} ${APPROVAL_WHY[parts.risk]}`,
        allowOnce: "Allow once",
        allowTab: parts.risk === "standard" ? "Allow for this tab" : "Always ask for this kind",
        deny: "Deny",
        riskLabel: APPROVAL_RISK_LABEL[parts.risk],
    };
}

/**
 * Plain-text approval banner copy. `risk` is "standard" | "sensitive" |
 * "destructive" (case-insensitive; anything else is standard): the body
 * says why approval is required for that level, and sensitive/destructive
 * actions use "Always ask for this kind" for the tab-wide button. When no
 * `summary` is given, the headline derives from toolName/host/target
 * ("navigate on example.com — /next"), falling back to "This action".
 * All fields are single-line cleaned and capped; junk input yields the
 * default standard-risk copy. Never throws.
 */
export function buildApprovalCopy(input: ApprovalCopyInput): AgentApprovalCopy {
    try {
        const record: Record<string, unknown> = isRecord(input) ? input : {};
        return approvalCopyFromParts({
            summary: cleanSingleLine(record.summary, MAX_SUMMARY_LENGTH),
            host: cleanSingleLine(record.host, MAX_HOST_LENGTH),
            target: cleanSingleLine(record.target, MAX_TARGET_LENGTH),
            toolName: sanitizeToolName(record.toolName),
            risk: sanitizeRisk(record.risk),
        });
    } catch {
        return approvalCopyFromParts({ summary: "", host: "", target: "", toolName: "", risk: "standard" });
    }
}
