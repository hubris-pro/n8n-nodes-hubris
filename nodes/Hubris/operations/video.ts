import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { hubrisRequest, hubrisRequestBinary } from '../lib/api';
import { dataUrlFromBinary } from '../lib/binary';
import { withCostRub } from '../lib/cost';
import { issueError, plural } from '../lib/issue';
import type { Issue } from '../lib/issue';
import { findCatalogModel, getModelId, requiredVideoInputs } from '../lib/models';
import type { VideoCapabilities } from '../lib/models';
import type { OperationHandler } from './types';

/**
 * Video generation is asynchronous: Generate starts the job and returns its id,
 * Get checks one job and downloads the file once it is ready. The node never
 * waits or polls on its own — waiting belongs in the workflow (a Wait node plus
 * Get, or an If loop), so the user stays in control of timing and retries.
 */
interface VideoJob extends IDataObject {
	id: string;
	status: 'pending' | 'in_progress' | 'completed' | 'failed';
}

type FrameType = 'first_frame' | 'last_frame';

async function frameImage(
	ctx: IExecuteFunctions,
	i: number,
	binaryField: unknown,
	url: unknown,
	frameType: FrameType,
): Promise<IDataObject | undefined> {
	if (typeof binaryField === 'string' && binaryField) {
		const binary = ctx.helpers.assertBinaryData(i, binaryField);
		const buffer = await ctx.helpers.getBinaryDataBuffer(i, binaryField);
		return {
			type: 'image_url',
			image_url: { url: dataUrlFromBinary(buffer, binary.mimeType || 'image/png') },
			frame_type: frameType,
		};
	}
	if (typeof url === 'string' && url.trim()) {
		return { type: 'image_url', image_url: { url: url.trim() }, frame_type: frameType };
	}
	return undefined;
}

async function downloadVideo(ctx: IExecuteFunctions, id: string) {
	const { buffer, contentType } = await hubrisRequestBinary(ctx, {
		method: 'GET',
		path: `/videos/${encodeURIComponent(id)}/content`,
		qs: { index: 0 },
	});
	const mime = contentType.startsWith('video/') ? contentType : 'video/mp4';
	return ctx.helpers.prepareBinaryData(buffer, `${id}.mp4`, mime);
}

export type ReferenceKind = 'image' | 'video';

export interface VideoReference {
	kind: ReferenceKind;
	/** https link, or a data:image URL for pictures read from a binary field. */
	url: string;
}

/** The `input_references` part of POST /videos. */
export function referenceParts(refs: VideoReference[]): IDataObject[] {
	return refs.map((r) =>
		r.kind === 'video'
			? { type: 'video_url', video_url: { url: r.url } }
			: { type: 'image_url', image_url: { url: r.url } },
	);
}

/** 10 MB of base64 text, the API limit for a picture sent as a data: URL. */
const MAX_DATA_URL_LENGTH = 10 * 1024 * 1024;

/**
 * API rules for references (1 to 4, at most one video, video only by https link) and
 * what the model takes, from its `video_capabilities`. Undefined when all is fine.
 */
export function videoReferencesError(
	caps: VideoCapabilities | undefined,
	refs: VideoReference[],
	frameCount: number,
	modelId: string,
): Issue | undefined {
	if (refs.length > 4) {
		return {
			message: `'Input References' has ${refs.length} items, the limit is 4`,
			description: `Remove ${plural(refs.length - 4, 'reference')}.`,
		};
	}
	const videos = refs.filter((r) => r.kind === 'video');
	if (videos.length > 1) {
		return {
			message: `'Input References' has ${videos.length} videos, the limit is 1`,
			description: 'Keep one source video.',
		};
	}
	if (videos.some((r) => !/^https:\/\//i.test(r.url))) {
		return {
			message: "'Input References': a video must be an https:// link",
			description: 'Use a direct link to an mp4, mov or webm file up to 50 MB, served without redirects.',
		};
	}
	if (refs.some((r) => r.url.startsWith('data:') && r.url.length > MAX_DATA_URL_LENGTH)) {
		return {
			message: "'Input References': an image from a binary field is over 10 MB in base64",
			description: "Use an https:// link to the image instead: set 'Content Source' to 'URL'.",
		};
	}
	if (!caps) return undefined;
	const takes = caps.input_references ?? [];
	for (const kind of ['image', 'video'] as const) {
		if (refs.some((r) => r.kind === kind) && !takes.includes(kind)) {
			return {
				message: `${modelId} does not take a reference ${kind} in 'Input References'`,
				description: `Remove the ${kind}, or pick a model that works with a source ${kind}.`,
			};
		}
	}
	for (const need of requiredVideoInputs(caps)) {
		const has = refs.some((r) => r.kind === need) || (need === 'image' && frameCount > 0);
		if (!has) {
			return {
				message: `${modelId} needs a source ${need}`,
				description:
					need === 'image'
						? "Add a photo in 'Input References', or set a first frame."
						: "Add the source video as an https:// link in 'Input References'.",
			};
		}
	}
	return undefined;
}

interface ReferenceParams extends IDataObject {
	kind?: ReferenceKind;
	source?: 'binary' | 'url';
	binaryPropertyName?: string;
	url?: string;
}

async function readReference(
	ctx: IExecuteFunctions,
	i: number,
	p: ReferenceParams,
): Promise<VideoReference> {
	const kind = p.kind ?? 'image';
	if (kind === 'video' || p.source === 'url') return { kind, url: (p.url ?? '').trim() };
	const field = p.binaryPropertyName || 'data';
	const binary = ctx.helpers.assertBinaryData(i, field);
	const buffer = await ctx.helpers.getBinaryDataBuffer(i, field);
	const mime = binary.mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png';
	return { kind, url: dataUrlFromBinary(buffer, mime) };
}

export const generate: OperationHandler = async (ctx, i) => {
	const model = getModelId(ctx, i);
	const prompt = ctx.getNodeParameter('prompt', i) as string;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;

	const body: IDataObject = { model, prompt };
	if (typeof options.duration === 'number' && options.duration > 0) body.duration = options.duration;
	if (typeof options.seed === 'number' && options.seed !== 0) body.seed = options.seed;
	for (const key of ['resolution', 'aspect_ratio', 'size'] as const) {
		if (typeof options[key] === 'string' && options[key]) body[key] = options[key];
	}
	if (options.generate_audio === true) body.generate_audio = true;
	if (typeof options.upscale_factor === 'number' && options.upscale_factor > 0) {
		body.upscale_factor = options.upscale_factor;
	}
	if (typeof options.creativity === 'number' && options.creativity >= 0) {
		body.creativity = options.creativity;
	}
	const frames = [
		await frameImage(ctx, i, options.firstFrameBinary, options.firstFrameUrl, 'first_frame'),
		await frameImage(ctx, i, options.lastFrameBinary, options.lastFrameUrl, 'last_frame'),
	].filter((f): f is IDataObject => f !== undefined);
	if (frames.length) body.frame_images = frames;

	const params = ctx.getNodeParameter('inputReferences.items', i, []) as ReferenceParams[];
	const refs: VideoReference[] = [];
	for (const p of params) refs.push(await readReference(ctx, i, p));
	const caps = (await findCatalogModel(ctx, 'video', model))?.video_capabilities;
	const issue = videoReferencesError(caps, refs, frames.length, model);
	if (issue) throw issueError(ctx, i, issue);
	if (refs.length) body.input_references = referenceParts(refs);

	const job = await hubrisRequest<VideoJob>(ctx, { method: 'POST', path: '/videos', body });
	return [{ json: job, pairedItem: { item: i } }];
};

export const get: OperationHandler = async (ctx, i) => {
	const id = (ctx.getNodeParameter('videoId', i) as string).trim();
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const job = await hubrisRequest<VideoJob>(ctx, {
		method: 'GET',
		path: `/videos/${encodeURIComponent(id)}`,
	});

	const item: INodeExecutionData = { json: withCostRub(job), pairedItem: { item: i } };
	if (job.status === 'completed' && options.download !== false) {
		const field = (options.binaryPropertyName as string) || 'data';
		item.binary = { [field]: await downloadVideo(ctx, job.id) };
	}
	return [item];
};
