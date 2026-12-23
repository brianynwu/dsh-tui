/** Composer shortcuts owned by dsh-tui. pi-tui's editor and modal bindings stay in their own components. */
import { type KeyId } from '@earendil-works/pi-tui';
import type { Agent } from '@deepseek-ai/dsh-agent';
export declare const DEFAULT_KEYS: Readonly<{
    readonly cards: "ctrl+t";
    readonly tools: "alt+t";
    readonly reasoning: "alt+r";
    readonly context: "alt+c";
    readonly redraw: "ctrl+l";
    readonly cancel: "escape";
    readonly interruptOrExit: "ctrl+c";
    readonly exit: "ctrl+d";
    readonly cyclePermission: "shift+tab";
    readonly agents: "ctrl+g";
    readonly subagentPrev: "left";
    readonly subagentNext: "right";
    readonly subagentBack: "escape";
}>;
export type TuiAction = keyof typeof DEFAULT_KEYS;
export type TuiKeyBindings = Partial<Record<TuiAction, string>>;
export type ResolvedTuiKeys = Readonly<Record<TuiAction, KeyId>>;
export type TuiKeyContext = 'composer' | 'subagentBrowser' | 'modal';
/** Validate and canonicalize pi-tui's KeyId grammar before passing it to matchesKey. */
export declare function parseBinding(value: string): KeyId;
/** Reject an entire replacement map if any binding is invalid or a safety action is unreachable. */
export declare function resolveKeymap(overrides: Record<string, string> | undefined): ResolvedTuiKeys;
/** One atomic in-memory replacement for a config reload. Invalid maps leave the last good map active. */
export declare class TuiKeymap {
    private current;
    constructor(overrides?: Record<string, string>);
    replace(overrides: Record<string, string>): void;
    binding(action: TuiAction): KeyId;
    resolve(data: string, context?: TuiKeyContext): TuiAction | undefined;
}
/**
 * The composer action one input event triggers. While a modal (an overlay or the focused subagent strip) owns the
 * keys, none: the key goes to that modal, so Esc on an approval dialog rejects without cancelling the turn. A key
 * release (kitty `\x1b[27;1:3u` for Esc) is not a press and triggers none, so releasing Esc never cancels a turn
 * (L-248); presses and repeats resolve through the keymap.
 */
export declare function composerAction(keymap: TuiKeymap, data: string, modalOwnsKeys?: boolean): TuiAction | undefined;
/**
 * The composer's `cancel` action: cancels the running turn as a user cancel.
 * @returns whether a turn was running and is now cancelled; `false` leaves the key unconsumed.
 */
export declare function cancelRunningTurn(agent: Pick<Agent, 'status' | 'cancel'>): boolean;
//# sourceMappingURL=keymap.d.ts.map