/**
 * Terminal approval answerer for the interactive chat channel. Claims every
 * `approval/request` in the TUI process, presents one approval dialog at a time
 * through the overlay manager's FIFO, and maps each way a dialog closes onto the
 * closed {@link ApprovalOutcome} vocabulary. Only an explicit Allow on the active
 * dialog of a live request grants; every other path fails closed.
 * @module @deepseek-ai/dsh-tui/chat/approval
 */
import { type Component, type Focusable } from '@earendil-works/pi-tui';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Palette } from '../components/theme.ts';
import type { ChatChannelDeps } from './channel.ts';
/** What one approval dialog shows, already taken from the request. */
export interface ApprovalPrompt {
    readonly agent: string;
    readonly toolName: string;
    readonly reason?: string;
    readonly callId?: string;
}
/**
 * The approval dialog: the request's fields and two choices. Focus starts on
 * Reject, so Allow takes a focus move (Left, Right or Tab) and then Enter; Enter
 * on Reject and Esc reject. Every other key, and every key release, is ignored.
 */
export declare class ApprovalDialog implements Component, Focusable {
    private readonly prompt;
    private readonly palette;
    private readonly answer;
    private choice;
    focused: boolean;
    constructor(prompt: ApprovalPrompt, palette: Palette, answer: (outcome: 'allowed-once' | 'rejected') => void);
    invalidate(): void;
    handleInput(data: string): void;
    render(width: number): string[];
}
/** Collaborators the approval answerer needs from the chat channel. */
export interface ApprovalAnswererDeps extends ChatChannelDeps {
    /** Raw terminal write path, outside the render tree. */
    writeTerminal(bytes: string): void;
    /** Display label of the requesting agent (root or subagent). */
    agentLabel(agent: Agent): string;
}
/** Approval answerer for one chat channel. */
export interface ApprovalAnswerer {
    /** Remove the `approval/request` registration. */
    unregister(): void;
}
/**
 * Register the terminal approval answerer for one chat channel. The overlay
 * manager owns the FIFO, the one active dialog, abort and disposal; this keeps
 * the dialog and the outcome mapping. Registered at chat start, after herdr's
 * boot-time pass-through listener, and never delegates to `next`.
 * @param deps - channel collaborators and overlay host.
 * @returns the controller used at shutdown to unregister.
 */
export declare function createApprovalAnswerer(deps: ApprovalAnswererDeps): ApprovalAnswerer;
//# sourceMappingURL=approval.d.ts.map