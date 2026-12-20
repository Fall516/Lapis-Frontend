export interface DeepSeekConnection { baseUrl?: unknown; model?: unknown }
export function isDeepSeekConnection(connection: DeepSeekConnection | null | undefined): boolean;
export function isDeepSeekReasoningModel(model: unknown): boolean;
export function deepSeekOutputTokenBudget(model: unknown, requested: unknown, floor?: number): number | undefined;
export function deepSeekCacheMessages<T extends { content?: unknown }>(messages: T[], connection: DeepSeekConnection): T[];
export function deepSeekCacheUsage<T>(usage: T): T;
