import type { IDataObject } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { hubrisRequest, hubrisRequestBinary } from '../lib/api';
import { audioFormatFromBinary } from '../lib/binary';
import { withCostRub } from '../lib/cost';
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
): string | undefined {
	const keyterms = p.keyterms?.length ?? 0;
	if (keyterms > 1000) return `Key Terms accepts up to 1000 terms, got ${keyterms}`;
	if (!caps) return undefined;
	if (p.diarize && caps.diarize === false) {
		return 'This model does not label speakers. Pick a model with "speaker labels" in the list.';
	}
	if (keyterms) {
		if (!caps.keyterms_max) return 'This model does not accept key terms';
		if (keyterms > caps.keyterms_max) {
			return `This model accepts up to ${caps.keyterms_max} key terms, got ${keyterms}`;
		}
	}
	if (p.responseFormat && caps.response_formats?.length && !caps.response_formats.includes(p.responseFormat)) {
		return `This model returns only ${caps.response_formats.join(', ')}`;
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
		throw new NodeOperationError(
			ctx.getNode(),
			'Unsupported audio format. Use wav, mp3, flac, m4a, ogg, webm or aac.',
			{ itemIndex: i },
		);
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
		const error = transcriptionCapsError(caps, params);
		if (error) throw new NodeOperationError(ctx.getNode(), error, { itemIndex: i });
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

/** Check speed, instructions and format against the model's `speech_capabilities`. */
export function speechCapsError(
	caps: SpeechCapabilities | undefined,
	p: Pick<SpeechParams, 'speed' | 'instructions' | 'responseFormat'>,
): string | undefined {
	if (!caps) return undefined;
	if (typeof p.speed === 'number' && p.speed !== 1) {
		if (!caps.speed) return 'This model does not support Speed';
		if (p.speed < caps.speed.min || p.speed > caps.speed.max) {
			return `Speed for this model must be between ${caps.speed.min} and ${caps.speed.max}, got ${p.speed}`;
		}
	}
	if (p.instructions?.trim() && caps.instructions === false) {
		return 'This model does not support Instructions';
	}
	if (caps.response_formats?.length && !caps.response_formats.includes(p.responseFormat)) {
		return `This model returns only ${caps.response_formats.join(', ')}. Change Response Format.`;
	}
	return undefined;
}

/** MP3 when the model has it, else WAV, else the first format the model lists. */
export function defaultSpeechFormat(caps: SpeechCapabilities | undefined): string {
	const formats = caps?.response_formats ?? [];
	if (!formats.length || formats.includes('mp3')) return 'mp3';
	return formats.includes('wav') ? 'wav' : formats[0];
}

const SPEECH_FILE: Record<string, { ext: string; mime: string }> = {
	mp3: { ext: 'mp3', mime: 'audio/mpeg' },
	pcm: { ext: 'pcm', mime: 'audio/pcm' },
	wav: { ext: 'wav', mime: 'audio/wav' },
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
	const error = speechCapsError(caps, params);
	if (error) throw new NodeOperationError(ctx.getNode(), error, { itemIndex: i });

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
