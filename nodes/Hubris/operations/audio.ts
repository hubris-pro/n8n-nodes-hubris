import type { IDataObject } from 'n8n-workflow';
import { hubrisRequest, hubrisRequestBinary } from '../lib/api';
import { audioFormatFromBinary } from '../lib/binary';
import { withCostRub } from '../lib/cost';
import { issueError } from '../lib/issue';
import type { Issue } from '../lib/issue';
import { findCatalogModel, getModelId } from '../lib/models';
import type { SpeechCapabilities, TranscriptionCapabilities } from '../lib/models';
import type { OperationHandler } from './types';

/** Split a comma- or newline-separated list, or parse a JSON array of strings. */
export function parseKeyterms(raw: unknown): string[] {
	if (Array.isArray(raw)) return raw.map((t) => String(t).trim()).filter(Boolean);
	if (typeof raw !== 'string') return [];
	const trimmed = raw.trim();
	if (trimmed.startsWith('[')) {
		try {
			const parsed: unknown = JSON.parse(trimmed);
			if (Array.isArray(parsed)) return parsed.map((t) => String(t).trim()).filter(Boolean);
		} catch {
			// not JSON — split as plain text below
		}
	}
	return trimmed
		.split(/[\n,]/)
		.map((t) => t.trim())
		.filter(Boolean);
}

export interface TranscribeParams {
	model: string;
	data: string;
	format: string;
	language?: string;
	prompt?: string;
	temperature?: number;
	responseFormat?: string;
	diarize?: boolean;
	keyterms?: string[];
}

/** JSON body of /audio/transcriptions. The audio goes as base64 in `input_audio`. */
export function buildTranscriptionBody(p: TranscribeParams): IDataObject {
	const body: IDataObject = { model: p.model, input_audio: { data: p.data, format: p.format } };
	if (p.language) body.language = p.language;
	if (p.prompt) body.prompt = p.prompt;
	if (typeof p.temperature === 'number') body.temperature = p.temperature;
	if (p.responseFormat) body.response_format = p.responseFormat;
	if (p.diarize) body.diarize = true;
	if (p.keyterms?.length) body.keyterms = p.keyterms;
	return body;
}

/** What the model cannot do among the requested transcription options; undefined when all is fine. */
export function transcriptionCapsError(
	caps: TranscriptionCapabilities | undefined,
	p: Pick<TranscribeParams, 'diarize' | 'keyterms' | 'responseFormat'>,
	modelId: string,
): Issue | undefined {
	const keyterms = p.keyterms?.length ?? 0;
	if (keyterms > 1000) {
		return {
			message: `'Key Terms' has ${keyterms} terms, the limit is 1000`,
			description: 'Keep the 1000 most important names and terms.',
		};
	}
	if (!caps) return undefined;
	if (p.diarize && caps.diarize === false) {
		return {
			message: `'Identify Speakers' is not available for ${modelId}`,
			description:
				"Turn 'Identify Speakers' off, or pick a model marked 'speaker labels' in the 'Model' list.",
		};
	}
	if (keyterms) {
		if (!caps.keyterms_max) {
			return {
				message: `'Key Terms' is not available for ${modelId}`,
				description: "Clear 'Key Terms', or pick a model marked 'key terms' in the 'Model' list.",
			};
		}
		if (keyterms > caps.keyterms_max) {
			return {
				message: `'Key Terms' has ${keyterms} terms, ${modelId} takes up to ${caps.keyterms_max}`,
				description: `Keep the ${caps.keyterms_max} most important names and terms.`,
			};
		}
	}
	const formats = caps.response_formats ?? [];
	if (p.responseFormat && formats.length && !formats.includes(p.responseFormat)) {
		return {
			message: `'Response Format' ${p.responseFormat} is not available for ${modelId}`,
			description: `Choose one of: ${formats.join(', ')}.`,
		};
	}
	return undefined;
}

export const transcribe: OperationHandler = async (ctx, i) => {
	const model = getModelId(ctx, i);
	const field = ctx.getNodeParameter('binaryPropertyName', i) as string;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const binary = ctx.helpers.assertBinaryData(i, field);
	const format = audioFormatFromBinary(binary);
	if (!format) {
		throw issueError(ctx, i, {
			message: `Cannot tell the audio format of '${binary.fileName ?? field}'`,
			description: 'Use a file named .wav, .mp3, .flac, .m4a, .ogg, .webm or .aac.',
		});
	}
	const params: Omit<TranscribeParams, 'data'> = {
		model,
		format,
		language: (options.language as string) || undefined,
		prompt: (options.prompt as string) || undefined,
		temperature: typeof options.temperature === 'number' ? options.temperature : undefined,
		responseFormat: (options.responseFormat as string) || undefined,
		diarize: options.diarize === true,
		keyterms: parseKeyterms(options.keyterms),
	};
	if (params.diarize || params.keyterms?.length) {
		const caps = (await findCatalogModel(ctx, 'transcription', model))?.transcription_capabilities;
		const issue = transcriptionCapsError(caps, params, model);
		if (issue) throw issueError(ctx, i, issue);
	}
	const buffer = await ctx.helpers.getBinaryDataBuffer(i, field);
	const body = buildTranscriptionBody({ ...params, data: buffer.toString('base64') });

	const response = await hubrisRequest(ctx, {
		method: 'POST',
		path: '/audio/transcriptions',
		body,
	});
	return [{ json: withCostRub(response), pairedItem: { item: i } }];
};

export interface SpeechParams {
	model: string;
	input: string;
	voice: string;
	responseFormat: string;
	speed?: number;
	instructions?: string;
}

export function buildSpeechBody(p: SpeechParams): IDataObject {
	const body: IDataObject = {
		model: p.model,
		input: p.input,
		voice: p.voice,
		response_format: p.responseFormat,
	};
	if (typeof p.speed === 'number' && p.speed !== 1) body.speed = p.speed;
	if (p.instructions?.trim()) body.instructions = p.instructions.trim();
	return body;
}

/** Formats /audio/speech accepts; the catalog may list more (wav), which the API refuses. */
const SPEECH_FORMATS = ['mp3', 'pcm'];

/** The model's catalog formats that /audio/speech accepts. */
function speechFormats(caps: SpeechCapabilities | undefined): string[] {
	return (caps?.response_formats ?? []).filter((f) => SPEECH_FORMATS.includes(f));
}

/** Check speed, instructions and format against the model's `speech_capabilities`. */
export function speechCapsError(
	caps: SpeechCapabilities | undefined,
	p: Pick<SpeechParams, 'speed' | 'instructions' | 'responseFormat'>,
	modelId: string,
): Issue | undefined {
	const modelFormats = speechFormats(caps);
	const formats = modelFormats.length ? modelFormats : SPEECH_FORMATS;
	if (!formats.includes(p.responseFormat)) {
		return {
			message: `'Response Format' ${p.responseFormat} is not available for ${modelId}`,
			description: `Choose one of: ${formats.join(', ')}.`,
		};
	}
	if (!caps) return undefined;
	if (typeof p.speed === 'number' && p.speed !== 1) {
		if (!caps.speed) {
			return {
				message: `'Speed' is not available for ${modelId}`,
				description: "Set 'Speed' to 1, or pick a model with a speed range in the 'Model' list.",
			};
		}
		if (p.speed < caps.speed.min || p.speed > caps.speed.max) {
			return {
				message: `'Speed' ${p.speed} is out of range for ${modelId}`,
				description: `Use a value from ${caps.speed.min} to ${caps.speed.max}.`,
			};
		}
	}
	if (p.instructions?.trim() && caps.instructions === false) {
		return {
			message: `'Instructions' is not available for ${modelId}`,
			description: "Clear 'Instructions', or pick a model marked 'instructions' in the 'Model' list.",
		};
	}
	return undefined;
}

/** MP3 when the model has it or the catalog does not say, else PCM. */
export function defaultSpeechFormat(caps: SpeechCapabilities | undefined): string {
	const formats = speechFormats(caps);
	return !formats.length || formats.includes('mp3') ? 'mp3' : 'pcm';
}

const SPEECH_FILE: Record<string, { ext: string; mime: string }> = {
	mp3: { ext: 'mp3', mime: 'audio/mpeg' },
	pcm: { ext: 'pcm', mime: 'audio/pcm' },
};

export const speech: OperationHandler = async (ctx, i) => {
	const model = getModelId(ctx, i);
	const input = ctx.getNodeParameter('input', i) as string;
	const voice = ctx.getNodeParameter('voice', i) as string;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const field = (options.binaryPropertyName as string) || 'data';
	const params: SpeechParams = {
		model,
		input,
		voice,
		responseFormat: (options.responseFormat as string) || 'mp3',
		speed: typeof options.speed === 'number' ? options.speed : undefined,
		instructions: (options.instructions as string) || undefined,
	};

	const caps = (await findCatalogModel(ctx, 'speech', model))?.speech_capabilities;
	if (!options.responseFormat) params.responseFormat = defaultSpeechFormat(caps);
	const issue = speechCapsError(caps, params, model);
	if (issue) throw issueError(ctx, i, issue);

	const { buffer, contentType } = await hubrisRequestBinary(ctx, {
		method: 'POST',
		path: '/audio/speech',
		body: buildSpeechBody(params),
	});
	const file = SPEECH_FILE[params.responseFormat] ?? SPEECH_FILE.mp3;
	const mime = params.responseFormat === 'mp3' && contentType.startsWith('audio/') ? contentType : file.mime;
	return [
		{
			json: { model, voice, characters: input.length, format: params.responseFormat },
			binary: {
				[field]: await ctx.helpers.prepareBinaryData(buffer, `speech.${file.ext}`, mime),
			},
			pairedItem: { item: i },
		},
	];
};
