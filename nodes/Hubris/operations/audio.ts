import type { IBinaryKeyData, IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { hubrisRequest, hubrisRequestBinary } from '../lib/api';
import { audioFormatFromBinary, dataUrlFromBinary } from '../lib/binary';
import { withCostRub } from '../lib/cost';
import { issueError, plural } from '../lib/issue';
import type { Issue } from '../lib/issue';
import { findCatalogModel, getModelId, hasPriceLine } from '../lib/models';
import type { CatalogModel, SpeechCapabilities, TranscriptionCapabilities } from '../lib/models';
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
	timestampGranularities?: string[];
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
	if (p.timestampGranularities?.length) body.timestamp_granularities = p.timestampGranularities;
	return body;
}

/** What the model cannot do among the requested transcription options; undefined when all is fine. */
export function transcriptionCapsError(
	caps: TranscriptionCapabilities | undefined,
	p: Pick<TranscribeParams, 'diarize' | 'keyterms' | 'responseFormat' | 'timestampGranularities'>,
	modelId: string,
): Issue | undefined {
	const granularities = p.timestampGranularities ?? [];
	if (granularities.length && p.responseFormat !== 'verbose_json') {
		return {
			message: "'Timestamp Granularities' needs 'Response Format' set to Verbose JSON",
			description: "Set 'Response Format' to Verbose JSON: timestamps come only in that format.",
		};
	}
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
	if (granularities.length) {
		const takes = caps.timestamp_granularities ?? [];
		const missing = granularities.find((g) => !takes.includes(g));
		if (missing) {
			return {
				message: `'Timestamp Granularities' ${missing} is not available for ${modelId}`,
				description: takes.length
					? `Choose only: ${takes.join(', ')}.`
					: "Clear 'Timestamp Granularities', or pick a model marked 'timestamps' in the 'Model' list.",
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
		timestampGranularities: Array.isArray(options.timestampGranularities)
			? (options.timestampGranularities as string[])
			: [],
	};
	if (params.diarize || params.keyterms?.length || params.timestampGranularities?.length) {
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

export type SpeechReferenceKind = 'audio' | 'image' | 'video';

export interface SpeechReference {
	kind: SpeechReferenceKind;
	/** https link, or a data: URL for a file read from a binary field. */
	url: string;
	/** Audio format of a file from a binary field (wav, mp3, …). */
	format?: string;
}

export interface SpeechParams {
	model: string;
	input: string;
	voice?: string;
	responseFormat: string;
	speed?: number;
	instructions?: string;
	references?: SpeechReference[];
	separateTracks?: boolean;
}

/** The `input_references` part of POST /audio/speech: recordings as `{ url }` or `{ data }`. */
export function speechReferenceParts(refs: SpeechReference[]): IDataObject[] {
	return refs.map((r) => {
		if (r.kind === 'audio') {
			const source = r.url.startsWith('data:') ? { data: r.url } : { url: r.url };
			return { type: 'input_audio', input_audio: source };
		}
		return r.kind === 'video'
			? { type: 'video_url', video_url: { url: r.url } }
			: { type: 'image_url', image_url: { url: r.url } };
	});
}

export function buildSpeechBody(p: SpeechParams): IDataObject {
	const body: IDataObject = { model: p.model, input: p.input, response_format: p.responseFormat };
	if (p.voice) body.voice = p.voice;
	if (typeof p.speed === 'number' && p.speed !== 1) body.speed = p.speed;
	if (p.instructions?.trim()) body.instructions = p.instructions.trim();
	if (p.references?.length) body.input_references = speechReferenceParts(p.references);
	if (p.separateTracks) body.separate_tracks = true;
	return body;
}

const VOICE_SAMPLE_FORMATS_FOR_TRACKS = ['wav', 'mp3'];

/** Base64 of all samples together, kept under the 36 MiB request body limit of /audio/speech. */
const MAX_INLINE_SAMPLES_LENGTH = 35 * 1024 * 1024;

/** Splitting a 6-minute recording takes longer than plain speech. */
const SEPARATE_TRACKS_TIMEOUT_MS = 600_000;

/**
 * Samples, track separation and the voice, checked against the API rules and the
 * model's catalog row (`speech_capabilities.voice_reference`, input modalities and
 * the price lines of the video and track-separation modes). Undefined when all is fine.
 */
export function speechReferencesError(
	model: CatalogModel | undefined,
	p: Pick<SpeechParams, 'voice' | 'references' | 'separateTracks' | 'responseFormat'>,
	modelId: string,
): Issue | undefined {
	const refs = p.references ?? [];
	if (p.separateTracks && p.responseFormat === 'wav') {
		return {
			message: "'Separate Tracks' returns MP3 or PCM tracks, not WAV",
			description: "Set 'Response Format' to MP3 or PCM.",
		};
	}
	if (refs.length > 8) {
		return {
			message: `'Input References' has ${refs.length} items, the limit is 8`,
			description: `Remove ${plural(refs.length - 8, 'reference')}.`,
		};
	}
	const bad = refs.findIndex((r) => !r.url.startsWith('data:') && !/^https:\/\//i.test(r.url));
	if (bad >= 0) {
		return {
			message: `'Input References' item ${bad + 1}: the URL must start with https://`,
			description:
				refs[bad].kind === 'video'
					? 'A video goes only as a public https:// link.'
					: "Use a public https:// link, or set 'Content Source' to 'Binary Field'.",
		};
	}
	const long = refs.findIndex((r) => !r.url.startsWith('data:') && r.url.length > 2048);
	if (long >= 0) {
		return {
			message: `'Input References' item ${long + 1}: the URL is longer than 2048 characters`,
			description: 'Use a shorter link to the file.',
		};
	}
	const inline = refs.reduce((sum, r) => sum + (r.url.startsWith('data:') ? r.url.length : 0), 0);
	if (inline > MAX_INLINE_SAMPLES_LENGTH) {
		return {
			message: "'Input References' files are over 35 MB together in base64",
			description: "Use shorter recordings, or pass some of them as https:// links with 'Content Source' set to 'URL'.",
		};
	}
	const count = (kind: SpeechReferenceKind) => refs.filter((r) => r.kind === kind).length;
	const audios = count('audio');
	for (const kind of ['image', 'video'] as const) {
		if (count(kind) > 1) {
			return {
				message: `'Input References' has ${count(kind)} ${kind}s, the limit is 1`,
				description: `Keep one ${kind}.`,
			};
		}
	}
	if (count('image') && audios) {
		return {
			message: "'Input References': an image does not go with voice samples",
			description: 'Keep either the voice samples or the image.',
		};
	}
	if (p.separateTracks) {
		if (refs.length !== 1 || refs[0].kind !== 'audio') {
			return {
				message: "'Separate Tracks' needs exactly one voice sample in 'Input References'",
				description: 'Keep one WAV or MP3 recording, from 2 seconds to 6 minutes long, and nothing else.',
			};
		}
		const format = refs[0].format;
		if (format && !VOICE_SAMPLE_FORMATS_FOR_TRACKS.includes(format)) {
			return {
				message: `'Separate Tracks' takes a WAV or MP3 recording, got ${format}`,
				description: 'Convert the recording to WAV or MP3.',
			};
		}
	}
	const withSamples = refs.length > 0 || p.separateTracks === true;
	if (p.voice && withSamples) {
		return {
			message: "'Voice' is not used with 'Input References'",
			description: "Clear 'Voice': the voice comes from the samples.",
		};
	}
	if (!model) return undefined;
	const caps = model.speech_capabilities;
	if (p.separateTracks) {
		if (!hasPriceLine(model, 'track separation')) {
			return {
				message: `'Separate Tracks' is not available for ${modelId}`,
				description: "Turn 'Separate Tracks' off, or pick a model marked 'splits tracks' in the 'Model' list.",
			};
		}
	} else if (audios) {
		const max = caps?.voice_reference?.max ?? 0;
		if (!max) {
			return {
				message: `${modelId} does not take voice samples in 'Input References'`,
				description: "Remove the samples, or pick a model marked 'voice samples' in the 'Model' list.",
			};
		}
		if (audios > max) {
			return {
				message: `${modelId} takes up to ${plural(max, 'voice sample')} in 'Input References', got ${audios}`,
				description: `Remove ${plural(audios - max, 'sample')}.`,
			};
		}
	}
	if (count('image') && !(model.input_modalities ?? []).includes('image')) {
		return {
			message: `${modelId} does not take an image in 'Input References'`,
			description: "Remove the image, or pick a model marked 'voice samples' that takes pictures.",
		};
	}
	if (count('video') && !hasPriceLine(model, 'video reference')) {
		return {
			message: `${modelId} does not make sound for a video`,
			description: "Remove the video, or pick a model marked 'voices video' in the 'Model' list.",
		};
	}
	const voices = Array.isArray(model.supported_voices) ? model.supported_voices.length : 0;
	if (!withSamples && !p.voice && voices > 0) {
		return {
			message: `'Voice' is required for ${modelId}`,
			description: "Choose a voice from the list, or add voice samples in 'Input References' on models that take them.",
		};
	}
	return undefined;
}

/** Formats /audio/speech accepts. The API builds WAV from the provider's PCM for every model. */
const SPEECH_FORMATS = ['mp3', 'pcm', 'wav'];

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

/** MP3 when the model has it or the catalog does not say, else WAV (plays anywhere), else PCM. */
export function defaultSpeechFormat(caps: SpeechCapabilities | undefined): string {
	const formats = speechFormats(caps);
	if (!formats.length || formats.includes('mp3')) return 'mp3';
	return formats.includes('wav') ? 'wav' : 'pcm';
}

const SPEECH_FILE: Record<string, { ext: string; mime: string }> = {
	mp3: { ext: 'mp3', mime: 'audio/mpeg' },
	pcm: { ext: 'pcm', mime: 'audio/pcm' },
	wav: { ext: 'wav', mime: 'audio/wav' },
};

const TRACK_EXT: Record<string, string> = {
	'audio/mpeg': 'mp3',
	'audio/mp3': 'mp3',
	'audio/pcm': 'pcm',
	'audio/wav': 'wav',
};

export interface SpeechTrack {
	type?: string;
	description?: string;
	audio?: string;
	media_type?: string;
}

/** Binary field names for the tracks: `<field>_<type>`, numbered when a type repeats. */
export function trackFieldNames(field: string, tracks: SpeechTrack[]): string[] {
	const used = new Set<string>();
	return tracks.map((t, idx) => {
		const base = `${field}_${(t.type || `track${idx + 1}`).replace(/[^\w-]/g, '_')}`;
		let name = base;
		for (let n = 2; used.has(name); n++) name = `${base}_${n}`;
		used.add(name);
		return name;
	});
}

/** 20 MB, the API limit for one sample sent in the request body. */
const MAX_SAMPLE_BYTES = 20 * 1024 * 1024;

interface SpeechReferenceParams extends IDataObject {
	kind?: SpeechReferenceKind;
	source?: 'binary' | 'url';
	binaryPropertyName?: string;
	url?: string;
}

async function readSpeechReference(
	ctx: IExecuteFunctions,
	i: number,
	p: SpeechReferenceParams,
	idx: number,
): Promise<SpeechReference> {
	const kind = p.kind ?? 'audio';
	if (kind === 'video' || p.source === 'url') return { kind, url: (p.url ?? '').trim() };
	const field = p.binaryPropertyName || 'data';
	const binary = ctx.helpers.assertBinaryData(i, field);
	const buffer = await ctx.helpers.getBinaryDataBuffer(i, field);
	if (buffer.length > MAX_SAMPLE_BYTES) {
		throw issueError(ctx, i, {
			message: `'Input References' item ${idx + 1} is over 20 MB`,
			description: "Use a shorter file, or a public https:// link with 'Content Source' set to 'URL'.",
		});
	}
	if (kind === 'image') return { kind, url: dataUrlFromBinary(buffer, binary.mimeType || 'image/png') };
	const format = audioFormatFromBinary(binary);
	const mime = binary.mimeType?.startsWith('audio/')
		? binary.mimeType
		: `audio/${format === 'mp3' ? 'mpeg' : (format ?? 'wav')}`;
	return { kind, url: dataUrlFromBinary(buffer, mime), format };
}

export const speech: OperationHandler = async (ctx, i) => {
	const model = getModelId(ctx, i);
	const input = ctx.getNodeParameter('input', i) as string;
	const voice = (ctx.getNodeParameter('voice', i, '') as string) || undefined;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const field = (options.binaryPropertyName as string) || 'data';
	const refParams = ctx.getNodeParameter('inputReferences.items', i, []) as SpeechReferenceParams[];
	const references: SpeechReference[] = [];
	for (const [idx, p] of refParams.entries()) references.push(await readSpeechReference(ctx, i, p, idx));
	const params: SpeechParams = {
		model,
		input,
		voice,
		responseFormat: (options.responseFormat as string) || 'mp3',
		speed: typeof options.speed === 'number' ? options.speed : undefined,
		instructions: (options.instructions as string) || undefined,
		references,
		separateTracks: options.separateTracks === true,
	};

	const row = await findCatalogModel(ctx, 'speech', model);
	const caps = row?.speech_capabilities;
	if (!options.responseFormat) {
		const format = defaultSpeechFormat(caps);
		// Tracks come only as MP3 or PCM.
		params.responseFormat = params.separateTracks && format === 'wav' ? 'pcm' : format;
	}
	const issue = speechReferencesError(row, params, model) ?? speechCapsError(caps, params, model);
	if (issue) throw issueError(ctx, i, issue);

	if (params.separateTracks) {
		const response = await hubrisRequest<{ tracks?: SpeechTrack[] }>(ctx, {
			method: 'POST',
			path: '/audio/speech',
			body: buildSpeechBody(params),
			timeout: SEPARATE_TRACKS_TIMEOUT_MS,
		});
		const tracks = response.tracks ?? [];
		const names = trackFieldNames(field, tracks);
		const binary: IBinaryKeyData = {};
		for (const [idx, t] of tracks.entries()) {
			const mime = (t.media_type || 'audio/mpeg').split(';')[0].trim().toLowerCase();
			const ext = TRACK_EXT[mime] ?? 'mp3';
			const buffer = Buffer.from(t.audio ?? '', 'base64');
			binary[names[idx]] = await ctx.helpers.prepareBinaryData(buffer, `${names[idx]}.${ext}`, mime);
		}
		return [
			{
				json: {
					model,
					tracks: tracks.map((t, idx) => ({
						type: t.type,
						description: t.description,
						media_type: t.media_type,
						binaryField: names[idx],
					})),
				},
				binary,
				pairedItem: { item: i },
			},
		];
	}

	const { buffer, contentType } = await hubrisRequestBinary(ctx, {
		method: 'POST',
		path: '/audio/speech',
		body: buildSpeechBody(params),
	});
	const file = SPEECH_FILE[params.responseFormat] ?? SPEECH_FILE.mp3;
	const mime = params.responseFormat === 'mp3' && contentType.startsWith('audio/') ? contentType : file.mime;
	return [
		{
			json: { model, voice: voice ?? null, characters: input.length, format: params.responseFormat },
			binary: {
				[field]: await ctx.helpers.prepareBinaryData(buffer, `speech.${file.ext}`, mime),
			},
			pairedItem: { item: i },
		},
	];
};
