import type { IDataObject } from 'n8n-workflow';
import { hubrisRequest } from '../lib/api';
import { withCostRub } from '../lib/cost';
import { issueError, plural } from '../lib/issue';
import type { Issue } from '../lib/issue';
import { findCatalogModel, getModelId } from '../lib/models';
import type { EmbeddingCapabilities } from '../lib/models';
import { dataUrlFromBinary } from '../lib/binary';
import { readImageInput } from './image';
import type { OperationHandler } from './types';

/** A JSON array of strings is treated as a batch; anything else is a single text. */
export function parseEmbeddingInput(
	raw: string,
): { input: string | string[]; error?: undefined } | { input?: undefined; error: string } {
	const trimmed = raw.trim();
	if (!trimmed.startsWith('[')) return { input: raw };
	let parsed: unknown;
	try {
		parsed = JSON.parse(trimmed);
	} catch {
		return { input: raw };
	}
	if (!Array.isArray(parsed) || !parsed.every((v) => typeof v === 'string')) {
		return { error: 'Input array must contain only strings' };
	}
	return { input: parsed as string[] };
}

export type EmbeddingMediaKind = 'audio' | 'video' | 'file';

export interface EmbeddingMedia {
	kind: EmbeddingMediaKind;
	/** data: URL of the file from a binary field; the API takes nothing else for these parts. */
	dataUrl: string;
}

const MEDIA_PART: Record<EmbeddingMediaKind, string> = { audio: 'input_audio', video: 'input_video', file: 'input_file' };
const MEDIA_LABEL: Record<EmbeddingMediaKind, string> = { audio: 'audio', video: 'video', file: 'documents' };
const DEFAULT_MIME: Record<EmbeddingMediaKind, string> = {
	audio: 'audio/mpeg',
	video: 'video/mp4',
	file: 'application/pdf',
};

/** 35 MB of base64 for all files of one request, under the 36 MB body limit of /embeddings. */
const MAX_INLINE_LENGTH = 35 * 1024 * 1024;

const EXT_MIME: Record<string, string> = {
	wav: 'audio/wav',
	mp3: 'audio/mpeg',
	m4a: 'audio/mp4',
	ogg: 'audio/ogg',
	oga: 'audio/ogg',
	opus: 'audio/ogg',
	flac: 'audio/flac',
	aac: 'audio/aac',
	mp4: 'video/mp4',
	mov: 'video/quicktime',
	mkv: 'video/x-matroska',
	avi: 'video/x-msvideo',
	pdf: 'application/pdf',
	txt: 'text/plain',
	md: 'text/markdown',
	csv: 'text/csv',
	html: 'text/html',
};

/**
 * MIME type for the data URL: the binary's type without parameters (the API takes
 * `data:<type>;base64,` only), else by file extension, else the default of the kind.
 * `application/octet-stream` says nothing, so the extension decides then.
 */
export function mediaMimeOf(kind: EmbeddingMediaKind, binary: { mimeType?: string; fileName?: string }): string {
	const clean = (binary.mimeType ?? '').split(';')[0].trim().toLowerCase();
	if (clean && clean !== 'application/octet-stream') return clean;
	const ext = binary.fileName?.split('.').pop()?.toLowerCase() ?? '';
	if (ext === 'webm') return kind === 'audio' ? 'audio/webm' : 'video/webm';
	return EXT_MIME[ext] ?? DEFAULT_MIME[kind];
}

const KIND_NAME: Record<EmbeddingMediaKind, string> = { audio: 'Audio', video: 'Video', file: 'Document' };

/** A file whose type plainly belongs to another 'Content' kind, e.g. a PDF sent as audio. */
export function mediaKindError(kind: EmbeddingMediaKind, mime: string, index: number): Issue | undefined {
	const actual: EmbeddingMediaKind = mime.startsWith('audio/') ? 'audio' : mime.startsWith('video/') ? 'video' : 'file';
	if (actual === kind) return undefined;
	return {
		message: `'Input Media' item ${index + 1} is a ${mime} file, not ${MEDIA_LABEL[kind]}`,
		description: `Set 'Content' to ${KIND_NAME[actual]} for this item.`,
	};
}

/** All inline files of the request against the body limit. Links to images do not count. */
export function embeddingSizeError(images: string[], media: EmbeddingMedia[]): Issue | undefined {
	const inline = [...images, ...media.map((m) => m.dataUrl)]
		.filter((u) => u.startsWith('data:'))
		.reduce((sum, u) => sum + u.length, 0);
	if (inline <= MAX_INLINE_LENGTH) return undefined;
	return {
		message: "'Input Images' and 'Input Media' are over 35 MB together in base64",
		description: 'Keep files under about 26 MB in all, or pass images as https:// links.',
	};
}

/**
 * `input` of POST /embeddings. With images or media it is one multimodal item,
 * `{ content: [...] }` with a `text` part, `image_url` parts and `input_audio`,
 * `input_video`, `input_file` parts (`{ data }`), which the model turns into one vector.
 */
export function buildEmbeddingInput(
	input: string | string[],
	images: string[],
	media: EmbeddingMedia[] = [],
): { input: string | string[] | IDataObject[]; issue?: undefined } | { input?: undefined; issue: Issue } {
	if (!images.length && !media.length) {
		if (typeof input === 'string' && !input.trim()) {
			return {
				issue: {
					message: "'Input' is empty",
					description: "Enter the text to embed, or add pictures in 'Input Images'.",
				},
			};
		}
		return { input };
	}
	if (Array.isArray(input)) {
		return {
			issue: {
				message: "'Input' is a batch, which does not go with 'Input Images' or 'Input Media'",
				description: 'Use one text per item with images: each n8n item gets its own vector.',
			},
		};
	}
	const content: IDataObject[] = [];
	if (input.trim()) content.push({ type: 'text', text: input });
	for (const url of images) content.push({ type: 'image_url', image_url: { url } });
	for (const m of media) content.push({ type: MEDIA_PART[m.kind], [MEDIA_PART[m.kind]]: { data: m.dataUrl } });
	return { input: [{ content }] };
}

/** Images and media are refused before the request on models whose `embedding_capabilities.inputs` lack them. */
export function embeddingCapsError(
	caps: EmbeddingCapabilities | undefined,
	imageCount: number,
	modelId: string,
	media: EmbeddingMedia[] = [],
): Issue | undefined {
	if (!caps?.inputs) return undefined;
	if (imageCount && !caps.inputs.includes('image')) {
		return {
			message: `${modelId} does not take 'Input Images'`,
			description: "Remove the images, or pick a model marked 'text and images' in the 'Model' list.",
		};
	}
	for (const kind of ['audio', 'video', 'file'] as const) {
		const count = media.filter((m) => m.kind === kind).length;
		if (count && !caps.inputs.includes(kind)) {
			return {
				message: `${modelId} does not take ${MEDIA_LABEL[kind]} in 'Input Media'`,
				description: `Remove the ${MEDIA_LABEL[kind]} (${plural(count, 'item')}), or pick a model marked '${MEDIA_LABEL[kind]}' in the 'Model' list.`,
			};
		}
	}
	return undefined;
}

export const embed: OperationHandler = async (ctx, i) => {
	const model = getModelId(ctx, i);
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const parsed = parseEmbeddingInput(ctx.getNodeParameter('input', i, '') as string);
	if (parsed.error) {
		throw issueError(ctx, i, {
			message: "'Input' is a JSON array with items that are not strings",
			description: 'Send a JSON array of strings for a batch, or plain text for one vector.',
		});
	}

	const inputs = ctx.getNodeParameter('inputImages.items', i, []) as IDataObject[];
	const images: string[] = [];
	for (const [idx, p] of inputs.entries()) {
		images.push(await readImageInput(ctx, i, p, `'Input Images' item ${idx + 1}`));
	}
	const mediaParams = ctx.getNodeParameter('inputMedia.items', i, []) as IDataObject[];
	const media: EmbeddingMedia[] = [];
	for (const [idx, p] of mediaParams.entries()) {
		const kind = ((p.kind as string) || 'audio') as EmbeddingMediaKind;
		const field = (p.binaryPropertyName as string) || 'data';
		const binary = ctx.helpers.assertBinaryData(i, field);
		const mime = mediaMimeOf(kind, binary);
		const kindIssue = mediaKindError(kind, mime, idx);
		if (kindIssue) throw issueError(ctx, i, kindIssue);
		const buffer = await ctx.helpers.getBinaryDataBuffer(i, field);
		media.push({ kind, dataUrl: dataUrlFromBinary(buffer, mime) });
	}
	const built = buildEmbeddingInput(parsed.input as string | string[], images, media);
	if (built.issue) throw issueError(ctx, i, built.issue);
	if (images.length || media.length) {
		const caps = (await findCatalogModel(ctx, 'embeddings', model))?.embedding_capabilities;
		const issue = embeddingCapsError(caps, images.length, model, media) ?? embeddingSizeError(images, media);
		if (issue) throw issueError(ctx, i, issue);
	}

	const body: IDataObject = { model, input: built.input };
	if (typeof options.dimensions === 'number' && options.dimensions > 0) {
		body.dimensions = options.dimensions;
	}
	if (options.encodingFormat) body.encoding_format = options.encodingFormat;

	const response = await hubrisRequest(ctx, { method: 'POST', path: '/embeddings', body });
	const data = (response.data as IDataObject[] | undefined) ?? [];
	const base = withCostRub({ model: response.model, usage: response.usage });
	return data.map((row) => ({
		json: { ...base, index: row.index, embedding: row.embedding },
		pairedItem: { item: i },
	}));
};
