import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { hubrisRequest, hubrisRequestBinary } from '../lib/api';
import { issueError } from '../lib/issue';
import type { Issue } from '../lib/issue';
import { chatAudioFormatFromBinary, dataUrlFromBinary, wavFromPcm16 } from '../lib/binary';
import { withCostRub } from '../lib/cost';
import { getModelId } from '../lib/models';
import type { OperationHandler } from './types';

export type ChatMessage = { role: string; content: unknown };

export interface BuildMessagesParams {
	systemPrompt?: string;
	prompt?: string;
	imageDataUrl?: string;
	imageDetail?: string;
	/** Extra content parts sent after the prompt text, in order. */
	parts?: IDataObject[];
}

/** Validate the "Messages (JSON)" parameter. Returns an error text instead of throwing. */
export function parseMessagesJson(
	raw: string,
): { messages: ChatMessage[]; error?: undefined } | { messages?: undefined; error: string } {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { error: 'Messages must be valid JSON' };
	}
	if (!Array.isArray(parsed)) return { error: 'Messages must be a JSON array' };
	return { messages: parsed as ChatMessage[] };
}

export function buildChatMessages(p: BuildMessagesParams): ChatMessage[] {
	const messages: ChatMessage[] = [];
	if (p.systemPrompt?.trim()) messages.push({ role: 'system', content: p.systemPrompt });
	const parts: IDataObject[] = [];
	if (p.imageDataUrl) {
		parts.push({
			type: 'image_url',
			image_url: { url: p.imageDataUrl, detail: p.imageDetail ?? 'auto' },
		});
	}
	parts.push(...(p.parts ?? []));
	if (parts.length) {
		messages.push({ role: 'user', content: [{ type: 'text', text: p.prompt ?? '' }, ...parts] });
	} else {
		messages.push({ role: 'user', content: p.prompt ?? '' });
	}
	return messages;
}

export type AttachmentType = 'file' | 'image' | 'video' | 'audio';

/** One attachment of the simple prompt mode, already read from its binary field or URL. */
export interface ResolvedAttachment {
	type: AttachmentType;
	/** data: URL of a binary field, or the URL the user typed. */
	url?: string;
	/** Bare base64 of a voice recording (no data: prefix). */
	base64?: string;
	fileName?: string;
	detail?: string;
	processing?: string;
	format?: string;
}

/** Content part of a chat message for one attachment, in the shape the API documents. */
export function attachmentPart(a: ResolvedAttachment): IDataObject {
	switch (a.type) {
		case 'file': {
			const file: IDataObject = { file_data: a.url };
			if (a.fileName) file.filename = a.fileName;
			return { type: 'file', file };
		}
		case 'image':
			return { type: 'image_url', image_url: { url: a.url, detail: a.detail || 'auto' } };
		case 'video': {
			const video: IDataObject = { url: a.url };
			if (a.processing === 'agentic' || a.processing === 'static') video.processing = a.processing;
			return { type: 'video_url', video_url: video };
		}
		case 'audio':
			return { type: 'input_audio', input_audio: { data: a.base64, format: a.format } };
	}
}

/** OpenAI models reject FLAC and AAC recordings; say so before the request is sent. */
export function audioFormatError(modelId: string, format: string): Issue | undefined {
	if (modelId.startsWith('openai/') && (format === 'flac' || format === 'aac')) {
		return {
			message: `${modelId} does not take ${format} recordings in 'Attachments'`,
			description: 'Convert the recording to wav or mp3, or pick a model of another vendor.',
		};
	}
	return undefined;
}

interface AttachmentParams extends IDataObject {
	type?: AttachmentType;
	source?: 'binary' | 'url';
	binaryPropertyName?: string;
	url?: string;
	fileName?: string;
	imageDetail?: string;
	processing?: string;
	audioFormat?: string;
}

async function resolveAttachment(
	ctx: IExecuteFunctions,
	i: number,
	model: string,
	a: AttachmentParams,
): Promise<ResolvedAttachment> {
	const type = a.type ?? 'file';
	const fromUrl = type !== 'audio' && a.source === 'url';
	if (fromUrl) {
		const url = (a.url ?? '').trim();
		if (!/^https?:\/\//i.test(url)) {
			throw issueError(ctx, i, {
				message: `'Attachments': the URL must start with https:// (got '${url}')`,
				description: "Use a public link, or set 'Attachment Source' to 'Binary Field'.",
			});
		}
		return { type, url, fileName: a.fileName, detail: a.imageDetail, processing: a.processing };
	}
	const field = a.binaryPropertyName || 'data';
	const binary = ctx.helpers.assertBinaryData(i, field);
	const buffer = await ctx.helpers.getBinaryDataBuffer(i, field);
	if (type === 'audio') {
		const format =
			a.audioFormat && a.audioFormat !== 'auto' ? a.audioFormat : chatAudioFormatFromBinary(binary);
		if (!format) {
			throw issueError(ctx, i, {
				message: `Cannot tell the audio format of '${binary.fileName ?? field}' in 'Attachments'`,
				description: "Set 'Audio Format'. WebM recordings go to Audio → Transcribe instead.",
			});
		}
		const formatIssue = audioFormatError(model, format);
		if (formatIssue) throw issueError(ctx, i, formatIssue);
		return { type, base64: buffer.toString('base64'), format };
	}
	const fallbackMime = { file: 'application/pdf', image: 'image/png', video: 'video/mp4' }[type];
	return {
		type,
		url: dataUrlFromBinary(buffer, binary.mimeType || fallbackMime),
		fileName: a.fileName || (type === 'file' ? binary.fileName : undefined),
		detail: a.imageDetail,
		processing: a.processing,
	};
}

export interface AudioStreamResult {
	text: string;
	transcript: string;
	audio: Buffer;
	id?: string;
	model?: string;
	finish_reason?: string | null;
	usage?: IDataObject;
	error?: string;
}

/**
 * Collect a voice answer from the SSE body of a streamed chat completion: text from
 * `delta.content`, sound from `delta.audio.data`, subtitles from `delta.audio.transcript`
 * and `usage` from the final chunk. The whole body is read first, so no timers are used.
 */
export function collectAudioStream(sse: string): AudioStreamResult {
	const result: AudioStreamResult = { text: '', transcript: '', audio: Buffer.alloc(0) };
	const chunks: string[] = [];
	for (const rawLine of sse.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line.startsWith('data:')) continue;
		const data = line.slice(5).trim();
		if (!data || data === '[DONE]') continue;
		let chunk: IDataObject;
		try {
			chunk = JSON.parse(data) as IDataObject;
		} catch {
			continue;
		}
		const error = chunk.error as IDataObject | undefined;
		if (error) {
			result.error = String(error.message ?? 'The stream ended with an error');
			continue;
		}
		if (typeof chunk.id === 'string') result.id = chunk.id;
		if (typeof chunk.model === 'string') result.model = chunk.model;
		if (chunk.usage) result.usage = chunk.usage as IDataObject;
		const choice = ((chunk.choices as IDataObject[] | undefined) ?? [])[0];
		if (!choice) continue;
		if (choice.finish_reason) result.finish_reason = choice.finish_reason as string;
		const delta = (choice.delta as IDataObject | undefined) ?? {};
		if (typeof delta.content === 'string') result.text += delta.content;
		const audio = delta.audio as IDataObject | undefined;
		if (audio) {
			if (typeof audio.data === 'string' && audio.data) chunks.push(audio.data);
			if (typeof audio.transcript === 'string') result.transcript += audio.transcript;
		}
	}
	// Chunks padded to whole base64 groups decode one by one; otherwise join, then decode once.
	result.audio = chunks.every((c) => c.length % 4 === 0)
		? Buffer.concat(chunks.map((c) => Buffer.from(c, 'base64')))
		: Buffer.from(chunks.join(''), 'base64');
	return result;
}

/** Extract the concatenated text of a Responses API `output` array. */
export function responsesOutputText(output: unknown): string {
	if (!Array.isArray(output)) return '';
	return (output as IDataObject[])
		.filter((o) => o.type === 'message')
		.flatMap((o) => (Array.isArray(o.content) ? (o.content as IDataObject[]) : []))
		.filter((c) => c.type === 'output_text')
		.map((c) => String(c.text ?? ''))
		.join('');
}

/** Parse model output as JSON, tolerating a ```json fence around it. */
export function parseModelJson(text: string): unknown {
	const trimmed = text
		.trim()
		.replace(/^```(?:json)?\s*/i, '')
		.replace(/\s*```$/, '');
	return JSON.parse(trimmed);
}

function parseJsonOption(
	ctx: IExecuteFunctions,
	itemIndex: number,
	raw: unknown,
	label: string,
): unknown {
	if (raw === undefined || raw === null || raw === '') return undefined;
	if (typeof raw !== 'string') return raw;
	try {
		return JSON.parse(raw);
	} catch {
		throw new NodeOperationError(ctx.getNode(), `${label} must be valid JSON`, { itemIndex });
	}
}

function attachParsedJson(
	ctx: IExecuteFunctions,
	itemIndex: number,
	json: IDataObject,
	text: string,
): void {
	try {
		json.json = parseModelJson(text) as IDataObject;
	} catch {
		throw new NodeOperationError(ctx.getNode(), 'Model returned invalid JSON', {
			itemIndex,
			description: text.slice(0, 500),
		});
	}
}

/**
 * Voice answers need `modalities: ["text","audio"]` and `stream: true`. The streamed
 * body is read as a whole and the sound is assembled into one binary file.
 */
async function voiceAnswer(
	ctx: IExecuteFunctions,
	i: number,
	body: IDataObject,
	options: IDataObject,
	timeout: number,
	simplify: boolean,
	responseFormat: string,
): Promise<INodeExecutionData[]> {
	const format = (options.voiceFormat as string) || 'pcm16';
	const streamBody: IDataObject = {
		...body,
		modalities: ['text', 'audio'],
		audio: { voice: (options.voice as string) || 'alloy', format },
		stream: true,
		stream_options: { include_usage: true },
	};
	const { buffer } = await hubrisRequestBinary(ctx, {
		method: 'POST',
		path: '/chat/completions',
		body: streamBody,
		timeout,
	});
	const result = collectAudioStream(buffer.toString('utf8'));
	if (result.error) {
		throw issueError(ctx, i, {
			message: result.error,
			description: "The model stopped the voice answer. Run the node again, or turn 'Voice Answer' off.",
		});
	}
	const json: IDataObject = {
		text: result.text,
		transcript: result.transcript,
		finish_reason: result.finish_reason ?? null,
		model: result.model,
		usage: result.usage,
	};
	if (!simplify) json.id = result.id;
	if (responseFormat !== 'text') attachParsedJson(ctx, i, json, result.text || result.transcript);
	const item: INodeExecutionData = { json: withCostRub(json), pairedItem: { item: i } };
	if (result.audio.length) {
		const field = (options.voiceBinaryProperty as string) || 'data';
		const isPcm = format === 'pcm16';
		const file = isPcm ? wavFromPcm16(result.audio) : result.audio;
		const ext = isPcm ? 'wav' : format;
		const mime = ext === 'mp3' ? 'audio/mpeg' : `audio/${ext}`;
		item.binary = { [field]: await ctx.helpers.prepareBinaryData(file, `answer.${ext}`, mime) };
	}
	return [item];
}

/** The 'Fallback Models' option: IDs separated by commas or new lines, or a JSON array. */
export function parseFallbackModels(raw: unknown): { models: string[]; issue?: Issue } {
	let list: string[] = [];
	if (Array.isArray(raw)) list = raw.map(String);
	else if (typeof raw === 'string' && raw.trim()) {
		const trimmed = raw.trim();
		let parsed: unknown;
		if (trimmed.startsWith('[')) {
			try {
				parsed = JSON.parse(trimmed);
			} catch {
				parsed = undefined;
			}
		}
		list = Array.isArray(parsed) ? parsed.map(String) : trimmed.split(/[\n,]/);
	}
	const models = list.map((m) => m.trim()).filter(Boolean);
	if (models.length > 10) {
		return {
			models,
			issue: {
				message: `'Fallback Models' has ${models.length} models, the limit is 10`,
				description: `Keep the 10 you want tried first.`,
			},
		};
	}
	return { models };
}

/** `tool_choice` of /chat/completions from the 'Tool Choice' and 'Tool Name' options. */
export function toolChoiceOf(choice: unknown, name: unknown): { value?: IDataObject | string; issue?: Issue } {
	if (choice === undefined || choice === '') return {};
	if (choice !== 'function') return { value: String(choice) };
	const tool = typeof name === 'string' ? name.trim() : '';
	if (!tool) {
		return {
			issue: {
				message: "'Tool Choice' is 'Specific Tool', but 'Tool Name' is empty",
				description: "Enter the name of one of the tools in 'Tools (JSON)' in 'Tool Name'.",
			},
		};
	}
	return { value: { type: 'function', function: { name: tool } } };
}

/** A specific tool in 'Tool Choice' must be one of the tools in 'Tools (JSON)'. */
export function toolNameError(choice: IDataObject | string | undefined, tools: unknown): Issue | undefined {
	if (typeof choice !== 'object' || !Array.isArray(tools)) return undefined;
	const name = (choice.function as IDataObject | undefined)?.name;
	const names = tools
		.map((t) => ((t as IDataObject)?.function as IDataObject | undefined)?.name)
		.filter((n): n is string => typeof n === 'string');
	if (names.includes(name as string)) return undefined;
	return {
		message: `'Tool Name' ${String(name)} is not among the tools in 'Tools (JSON)'`,
		description: `Use one of: ${names.join(', ') || 'none defined'}.`,
	};
}

export const chat: OperationHandler = async (ctx, i) => {
	const model = getModelId(ctx, i);
	const mode = ctx.getNodeParameter('promptMode', i) as 'simple' | 'messages';
	const simplify = ctx.getNodeParameter('simplify', i) as boolean;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;

	let imageDataUrl: string | undefined;
	const imageProp = options.imageBinaryProperty as string | undefined;
	if (imageProp) {
		const binary = ctx.helpers.assertBinaryData(i, imageProp);
		const buffer = await ctx.helpers.getBinaryDataBuffer(i, imageProp);
		imageDataUrl = dataUrlFromBinary(buffer, binary.mimeType || 'image/png');
	}

	let messages: ChatMessage[];
	if (mode === 'messages') {
		const parsed = parseMessagesJson(ctx.getNodeParameter('messagesJson', i, '') as string);
		if (!parsed.messages) {
			throw new NodeOperationError(ctx.getNode(), parsed.error ?? 'Invalid messages', {
				itemIndex: i,
			});
		}
		messages = parsed.messages;
	} else {
		const attachments = ctx.getNodeParameter('attachments.items', i, []) as AttachmentParams[];
		const parts: IDataObject[] = [];
		for (const a of attachments) parts.push(attachmentPart(await resolveAttachment(ctx, i, model, a)));
		messages = buildChatMessages({
			systemPrompt: ctx.getNodeParameter('systemPrompt', i, '') as string,
			prompt: ctx.getNodeParameter('prompt', i, '') as string,
			imageDataUrl,
			imageDetail: options.imageDetail as string | undefined,
			parts,
		});
	}

	const body: IDataObject = { model, messages, stream: false };
	for (const key of ['temperature', 'top_p', 'frequency_penalty', 'presence_penalty'] as const) {
		if (typeof options[key] === 'number') body[key] = options[key];
	}
	if (typeof options.max_tokens === 'number' && options.max_tokens > 0) {
		body.max_tokens = options.max_tokens;
	}
	if (options.reasoningEffort && options.reasoningEffort !== 'default') {
		body.reasoning_effort = options.reasoningEffort;
	}
	if (typeof options.stop === 'string' && options.stop.trim()) {
		body.stop = options.stop
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
	}
	const tools = parseJsonOption(ctx, i, options.toolsJson, 'Tools');
	if (tools) body.tools = tools as IDataObject[];
	const fallback = parseFallbackModels(options.models);
	if (fallback.issue) throw issueError(ctx, i, fallback.issue);
	if (fallback.models.length) body.models = fallback.models;
	const toolChoice = toolChoiceOf(options.tool_choice, options.tool_name);
	if (toolChoice.issue) throw issueError(ctx, i, toolChoice.issue);
	if (toolChoice.value !== undefined) body.tool_choice = toolChoice.value;
	const issueOfTool = toolNameError(toolChoice.value, tools);
	if (issueOfTool) throw issueError(ctx, i, issueOfTool);
	if (typeof options.parallel_tool_calls === 'boolean') body.parallel_tool_calls = options.parallel_tool_calls;
	if (!tools && (body.tool_choice !== undefined || body.parallel_tool_calls !== undefined)) {
		const label = body.tool_choice !== undefined ? 'Tool Choice' : 'Parallel Tool Calls';
		throw issueError(ctx, i, {
			message: `'${label}' needs tools in 'Tools (JSON)'`,
			description: `Add the tool definitions in 'Tools (JSON)', or remove '${label}'.`,
		});
	}
	if (typeof options.seed === 'number' && options.seed !== 0) body.seed = options.seed;
	const responseFormat = (options.responseFormat as string) ?? 'text';
	if (responseFormat === 'json_object') body.response_format = { type: 'json_object' };
	if (responseFormat === 'json_schema') {
		const schema = parseJsonOption(ctx, i, options.jsonSchema, 'JSON Schema');
		if (!schema) {
			throw new NodeOperationError(
				ctx.getNode(),
				'JSON Schema is required for Response Format "JSON Schema"',
				{ itemIndex: i },
			);
		}
		body.response_format = {
			type: 'json_schema',
			json_schema: { name: 'answer', strict: true, schema },
		};
	}

	const timeout = ((options.timeout as number) || 300) * 1000;
	if (options.voiceAnswer === true) {
		return voiceAnswer(ctx, i, body, options, timeout, simplify, responseFormat);
	}
	const response = await hubrisRequest(ctx, {
		method: 'POST',
		path: '/chat/completions',
		body,
		timeout,
	});

	const choice = ((response.choices as IDataObject[] | undefined) ?? [])[0] ?? {};
	const message = (choice.message as IDataObject | undefined) ?? {};
	const text = typeof message.content === 'string' ? message.content : '';

	let json: IDataObject;
	if (simplify) {
		json = {
			text,
			finish_reason: choice.finish_reason ?? null,
			model: response.model,
			usage: response.usage,
		};
		if (message.tool_calls) json.tool_calls = message.tool_calls;
		if (message.reasoning) json.reasoning = message.reasoning;
	} else {
		json = { ...response };
	}
	if (responseFormat !== 'text') attachParsedJson(ctx, i, json, text);

	const item: INodeExecutionData = { json: withCostRub(json), pairedItem: { item: i } };
	const images = message.images as Array<{ image_url?: { url?: string } }> | undefined;
	if (Array.isArray(images) && images.length) {
		item.binary = {};
		for (const [idx, img] of images.entries()) {
			const match = /^data:([^;]+);base64,(.+)$/.exec(img.image_url?.url ?? '');
			if (!match) continue;
			item.binary[`image_${idx}`] = await ctx.helpers.prepareBinaryData(
				Buffer.from(match[2], 'base64'),
				`image_${idx}.png`,
				match[1],
			);
		}
	}
	return [item];
};

export const responses: OperationHandler = async (ctx, i) => {
	const model = getModelId(ctx, i);
	const rawInput = ctx.getNodeParameter('input', i) as string;
	const instructions = ctx.getNodeParameter('instructions', i, '') as string;
	const simplify = ctx.getNodeParameter('simplify', i) as boolean;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;

	let input: unknown = rawInput;
	const trimmed = rawInput.trim();
	if (trimmed.startsWith('[')) {
		try {
			input = JSON.parse(trimmed);
		} catch {
			// not JSON — send as plain text
		}
	}

	const body: IDataObject = { model, input: input as IDataObject, stream: false };
	if (instructions.trim()) body.instructions = instructions;
	if (typeof options.temperature === 'number') body.temperature = options.temperature;
	if (typeof options.max_output_tokens === 'number' && options.max_output_tokens > 0) {
		body.max_output_tokens = options.max_output_tokens;
	}
	if (options.reasoningEffort && options.reasoningEffort !== 'default') {
		body.reasoning = { effort: options.reasoningEffort };
	}
	const tools = parseJsonOption(ctx, i, options.toolsJson, 'Tools');
	if (tools) body.tools = tools as IDataObject[];
	const schema = parseJsonOption(ctx, i, options.jsonSchema, 'JSON Schema');
	if (schema) {
		body.text = { format: { type: 'json_schema', name: 'answer', strict: true, schema } };
	}

	const timeout = ((options.timeout as number) || 300) * 1000;
	const response = await hubrisRequest(ctx, { method: 'POST', path: '/responses', body, timeout });
	const outputText = responsesOutputText(response.output);

	const json: IDataObject = simplify
		? {
				output_text: outputText,
				id: response.id,
				model: response.model,
				usage: response.usage,
				output: response.output,
			}
		: { ...response, output_text: outputText };
	if (schema) attachParsedJson(ctx, i, json, outputText);
	return [{ json: withCostRub(json), pairedItem: { item: i } }];
};
