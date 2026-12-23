/**
 * Model-selection sub-controller for the interactive chat channel: the queued
 * `/model` command, the keyboard model selector overlay with reasoning-effort
 * selection, and resolution of the selected model's context window. Owns the
 * context-window cache the prompt and status views read. Picks are recorded
 * through the Agent's {@link Model}, so they are durable per session.
 * @module @deepseek-ai/dsh-tui/chat/model-command
 */
import type { Agent, Model } from '@deepseek-ai/dsh-agent';
import type { ChannelNotice, ChatChannelDeps } from './channel.ts';
/** Notice the composer shows when a message needs a route and no model is selected. */
export declare const NO_MODEL_NOTICE = "No model selected; choose one with /model.";
/**
 * The provider and model the next step runs on, which `@session` previews are sized for.
 * @param model - the driven Agent's model.
 * @returns the route, or undefined when no model is selected.
 */
export declare function nextStepRoute(model: Pick<Model, 'current'>): {
    provider: string;
    model: string;
} | undefined;
/**
 * Fill an unset route from the host's published default (`modelProviderDefault`) through the Agent's live
 * options, the model's last fallback. It never calls `select`: a host default is not the session's choice, so
 * nothing is recorded, and a later `/model` pick wins.
 * @param agent - the driven Agent.
 * @param published - the host's `{ provider, model }` context value, if any.
 * @returns whether the options now carry the default.
 */
export declare function seedHostDefault(agent: Pick<Agent, 'model' | 'options'>, published: unknown): boolean;
/** Collaborators the model controller needs from the chat channel. */
export interface ModelControllerDeps extends ChatChannelDeps, ChannelNotice {
    /** The driven Agent's model: the next step's route and its recorded picks. */
    readonly model: Model;
}
/** Model-selection controller for one chat channel. */
export interface ModelController {
    /** Resolved context window of the selected model, or `undefined` if unknown. */
    contextWindow(): number | undefined;
    /** Queue a `/model` command; empty argument opens the selector. */
    queueModelCommand(raw: string): void;
    /** Drop the pending context-window resolution (shutdown). */
    resetContextResolution(): void;
    /** Forget the tracked selector overlay (shutdown). */
    clearOverlay(): void;
    /** Remove the adapter-registration listener (channel detach). */
    detach(): void;
}
/**
 * Build the model-selection controller for one chat channel.
 * @param deps - channel collaborators and the Agent's model.
 * @returns the controller wired to the channel's overlay and prompt views.
 */
export declare function createModelController(deps: ModelControllerDeps): ModelController;
//# sourceMappingURL=model-command.d.ts.map