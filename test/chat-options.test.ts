import { describe, expect, it } from 'vitest';
import { chat, parseFallbackModels, toolChoiceOf, toolNameError } from '../nodes/Hubris/operations/text';
import { fakeCtx, path } from './fake-ctx';

const answer = () => ({
	body: { id: 'chatcmpl-1', model: 'openai/gpt-4o-mini', choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { cost: 12 } },
});
const tools = JSON.stringify([{ type: 'function', function: { name: 'get_weather', parameters: { type: 'object', properties: {} } } }]);
const run = (options: Record<string, unknown>) =>
	fakeCtx({ model: { value: 'anthropic/claude-sonnet-5' }, promptMode: 'simple', simplify: true, prompt: 'Hi', options }, answer);

describe('Chat: fallback models, tool choice, parallel tool calls, seed', () => {
	it('sends models, tool_choice, parallel_tool_calls and seed', async () => {
		const { ctx, sent } = run({
			models: 'openai/gpt-4o-mini, google/gemini-3.8-flash',
			toolsJson: tools,
			tool_choice: 'function',
			tool_name: ' get_weather ',
			parallel_tool_calls: false,
			seed: 42,
		});
		const [item] = await chat(ctx, 0);
		expect(path(sent[0])).toBe('/chat/completions');
		expect(sent[0].body).toMatchObject({
			model: 'anthropic/claude-sonnet-5',
			models: ['openai/gpt-4o-mini', 'google/gemini-3.8-flash'],
			tool_choice: { type: 'function', function: { name: 'get_weather' } },
			parallel_tool_calls: false,
			seed: 42,
		});
		expect(item.json.model).toBe('openai/gpt-4o-mini');
	});

	it('leaves the new fields out when not set', async () => {
		const { ctx, sent } = run({ seed: 0 });
		await chat(ctx, 0);
		for (const key of ['models', 'tool_choice', 'parallel_tool_calls', 'seed']) expect(sent[0].body).not.toHaveProperty(key);
	});

	it('refuses tool choice without tools, before the request', async () => {
		const { ctx, sent } = run({ tool_choice: 'required' });
		await expect(chat(ctx, 0)).rejects.toThrow("'Tool Choice' needs tools in 'Tools (JSON)'");
		expect(sent).toHaveLength(0);
	});

	it('refuses parallel tool calls without tools and an unknown tool name', async () => {
		const noTools = run({ parallel_tool_calls: true });
		await expect(chat(noTools.ctx, 0)).rejects.toThrow("'Parallel Tool Calls' needs tools in 'Tools (JSON)'");
		expect(noTools.sent).toHaveLength(0);
		const typo = run({ toolsJson: tools, tool_choice: 'function', tool_name: 'get_wether' });
		await expect(chat(typo.ctx, 0)).rejects.toThrow("'Tool Name' get_wether is not among the tools in 'Tools (JSON)'");
		expect(toolNameError('auto', JSON.parse(tools))).toBeUndefined();
	});

	it('parses fallback lists and checks the limit and the tool name', () => {
		expect(parseFallbackModels('a/b\n c/d ,')).toEqual({ models: ['a/b', 'c/d'] });
		expect(parseFallbackModels('["a/b", "c/d"]')).toEqual({ models: ['a/b', 'c/d'] });
		expect(parseFallbackModels(Array.from({ length: 11 }, (_, n) => `m/${n}`).join(',')).issue?.message).toBe(
			"'Fallback Models' has 11 models, the limit is 10",
		);
		expect(toolChoiceOf('none', '')).toEqual({ value: 'none' });
		expect(toolChoiceOf('function', '').issue?.message).toBe("'Tool Choice' is 'Specific Tool', but 'Tool Name' is empty");
		expect(toolChoiceOf(undefined, 'x')).toEqual({});
	});
});
