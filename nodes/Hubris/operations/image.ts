import type { IBinaryKeyData, IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { hubrisRequest } from '../lib/api';
import { dataUrlFromBinary, imageMimeOf } from '../lib/binary';
import { withCostRub } from '../lib/cost';
import { issueError, plural } from '../lib/issue';
import type { Issue } from '../lib/issue';
import { findCatalogModel, getModelId } from '../lib/models';
import { parseProviderOptions, vendorOf } from '../lib/provider-options';
import type { ImageCapabilities } from '../lib/models';
import type { OperationHandler } from './types';

interface GeneratedImage {
	b64_json?: string;
	media_type?: string;
	revised_prompt?: string;
}

const CHAT_ENDPOINT = '/v1/chat/completions';

/** Fields of the Image API that are sent as-is when set. */
const STRING_OPTIONS = ['aspect_ratio', 'resolution', 'quality', 'background', 'output_format'] as const;

export interface ImageRequest {
	model: string;
	prompt: string;
	options: IDataObject;
	/** data: URLs or https links of the input images, in order. */
	references: string[];
	mask?: string;
	markup?: string;
	/** The 'Provider Options' object, sent under the model's vendor. */
	providerOptions?: IDataObject;
}

/**
 * `provider.options` of POST /images/generations: the provider options under the model's
 * vendor, and the FLUX mask under black-forest-labs, merged when both are there.
 */
export function imageProviderPart(r: Pick<ImageRequest, 'model' | 'mask' | 'providerOptions'>): IDataObject | undefined {
	const options: IDataObject = {};
	if (r.providerOptions) options[vendorOf(r.model)] = { ...r.providerOptions };
	if (r.mask) {
		const bfl = (options['black-forest-labs'] as IDataObject | undefined) ?? {};
		options['black-forest-labs'] = { ...bfl, mask: r.mask };
	}
	return Object.keys(options).length ? { options } : undefined;
}

const imagePart = (url: string): IDataObject => ({ type: 'image_url', image_url: { url } });

/** Body of POST /images/generations. */
export function buildImageBody(r: ImageRequest): IDataObject {
	const o = r.options;
	const body: IDataObject = { model: r.model, prompt: r.prompt, response_format: 'b64_json' };
	if (typeof o.n === 'number' && o.n > 0) body.n = o.n;
	if (typeof o.size === 'string' && o.size.trim()) body.size = o.size.trim();
	for (const key of STRING_OPTIONS) {
		if (typeof o[key] === 'string' && o[key]) body[key] = o[key];
	}
	if (typeof o.output_compression === 'number' && o.output_compression >= 0 && o.output_compression < 100) {
		body.output_compression = o.output_compression;
	}
	if (typeof o.seed === 'number' && o.seed !== 0) body.seed = o.seed;
	for (const key of ['frame_count', 'frame_duration_ms'] as const) {
		if (typeof o[key] === 'number' && o[key] > 0) body[key] = o[key];
	}
	if (r.references.length) body.input_references = r.references.map(imagePart);
	if (r.markup) body.markup = imagePart(r.markup);
	const provider = imageProviderPart(r);
	if (provider) body.provider = provider;
	return body;
}

/**
 * Body of POST /chat/completions for models that draw in chat (Nano Banana, GPT-5 Image):
 * the input images go next to the prompt, size goes to `image_config`.
 */
export function buildChatImageBody(r: ImageRequest): IDataObject {
	const o = r.options;
	const content: unknown =
		r.references.length > 0
			? [{ type: 'text', text: r.prompt }, ...r.references.map(imagePart)]
			: r.prompt;
	const body: IDataObject = {
		model: r.model,
		modalities: ['image', 'text'],
		messages: [{ role: 'user', content }],
		stream: false,
	};
	const config: IDataObject = {};
	if (typeof o.aspect_ratio === 'string' && o.aspect_ratio) config.aspect_ratio = o.aspect_ratio;
	const size = (o.resolution as string) || (o.size as string);
	if (typeof size === 'string' && size.trim()) config.image_size = size.trim();
	if (typeof o.background === 'string' && o.background) config.background = o.background;
	if (Object.keys(config).length) body.image_config = config;
	return body;
}

const FRAME_LIMITS = {
	frame_count: { label: 'Frame Count', min: 2, max: 64 },
	frame_duration_ms: { label: 'Frame Duration (Ms)', min: 20, max: 2000 },
} as const;

/**
 * Output format and GIF frames: frames need GIF output and stay within the API ranges,
 * and the format must be one the model lists in `image_capabilities.output_format`.
 */
export function imageFormatError(
	caps: ImageCapabilities | undefined,
	options: IDataObject,
	modelId: string,
): Issue | undefined {
	const format = typeof options.output_format === 'string' ? options.output_format : '';
	const framed = Object.keys(FRAME_LIMITS).some((k) => typeof options[k] === 'number' && (options[k] as number) > 0);
	if (caps?.endpoint === CHAT_ENDPOINT && (framed || format === 'gif')) {
		return {
			message: `${modelId} draws in chat and makes no animated GIF`,
			description: "Clear the GIF settings, or pick a model that lists GIF, e.g. openai/gpt-image-2.6-flare.",
		};
	}
	if (caps && format === 'gif' && !(caps.output_format ?? []).includes('gif')) {
		return {
			message: `'Output Format' gif is not available for ${modelId}`,
			description: 'Pick a model that lists GIF, e.g. openai/gpt-image-2.6-flare, or another format.',
		};
	}
	for (const [key, limit] of Object.entries(FRAME_LIMITS)) {
		const value = options[key];
		if (typeof value !== 'number' || value <= 0) continue;
		if (format !== 'gif') {
			return {
				message: `'${limit.label}' works only with 'Output Format' GIF`,
				description: `Set 'Output Format' to GIF, or clear '${limit.label}'.`,
			};
		}
		if (value < limit.min || value > limit.max) {
			return {
				message: `'${limit.label}' ${value} is out of range`,
				description: `Use a value from ${limit.min} to ${limit.max}.`,
			};
		}
	}
	const formats = caps?.endpoint === CHAT_ENDPOINT ? [] : (caps?.output_format ?? []);
	if (format && formats.length && !formats.includes(format)) {
		return {
			message: `'Output Format' ${format} is not available for ${modelId}`,
			description: `Choose one of: ${formats.join(', ')}, or Model Default.`,
		};
	}
	return undefined;
}

/** Input image count, mask and markup checked against the model's `image_capabilities`. */
export function imageCapsError(
	caps: ImageCapabilities | undefined,
	r: Pick<ImageRequest, 'references' | 'mask' | 'markup' | 'providerOptions'>,
	modelId: string,
): Issue | undefined {
	if (!caps) return undefined;
	if (r.providerOptions && caps.endpoint === CHAT_ENDPOINT) {
		return {
			message: `'Provider Options' is not available for ${modelId}, which draws in chat`,
			description: "Clear 'Provider Options', or pick a model not marked 'draws in chat'.",
		};
	}
	const count = r.references.length;
	const refs = caps.input_references;
	if (!refs || refs.max === 0) {
		if (count) {
			return {
				message: `${modelId} does not take 'Input Images'`,
				description: "Remove the input images, or pick a model marked 'edits' in the 'Model' list.",
			};
		}
	} else {
		if (count < refs.min) {
			return {
				message: `${modelId} needs at least ${plural(refs.min, 'image')} in 'Input Images'`,
				description: "Add the picture to work on in 'Input Images'.",
			};
		}
		if (count > refs.max) {
			return {
				message: `${modelId} takes up to ${plural(refs.max, 'image')} in 'Input Images', got ${count}`,
				description: `Remove ${plural(count - refs.max, 'image')} from 'Input Images'.`,
			};
		}
	}
	for (const [kind, label] of [
		['mask', 'Mask Binary Field'],
		['markup', 'Markup Binary Field'],
	] as const) {
		if (r[kind] && caps.region_edit !== kind) {
			return {
				message: `${modelId} does not take '${label}'`,
				description: `Clear '${label}', or pick a model marked 'region edit: ${kind}' in the 'Model' list.`,
			};
		}
	}
	if ((r.mask || r.markup) && count === 0) {
		return {
			message: `'${r.mask ? 'Mask Binary Field' : 'Markup Binary Field'}' needs a source picture`,
			description: "Add the picture to edit in 'Input Images'. The mask or markup must have the same size.",
		};
	}
	return undefined;
}

interface ImageInputParams extends IDataObject {
	source?: 'binary' | 'url';
	binaryPropertyName?: string;
	url?: string;
}

async function binaryDataUrl(ctx: IExecuteFunctions, i: number, field: string): Promise<string> {
	const binary = ctx.helpers.assertBinaryData(i, field);
	const buffer = await ctx.helpers.getBinaryDataBuffer(i, field);
	return dataUrlFromBinary(buffer, binary.mimeType || 'image/png');
}

/** Read an image from a binary field (as a data: URL) or take a typed https link. */
export async function readImageInput(
	ctx: IExecuteFunctions,
	i: number,
	p: ImageInputParams,
	label: string,
): Promise<string> {
	if (p.source === 'url') {
		const url = (p.url ?? '').trim();
		if (!/^https:\/\//i.test(url)) {
			throw issueError(ctx, i, {
				message: `${label}: the URL must start with https://`,
				description: "Use a direct https:// link to the image, or set 'Image Source' to 'Binary Field'.",
			});
		}
		return url;
	}
	return binaryDataUrl(ctx, i, p.binaryPropertyName || 'data');
}

export const generate: OperationHandler = async (ctx, i) => {
	const model = getModelId(ctx, i);
	const prompt = ctx.getNodeParameter('prompt', i) as string;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const field = (options.binaryPropertyName as string) || 'data';
	const separate = options.separateItems !== false;

	const inputs = ctx.getNodeParameter('inputImages.items', i, []) as ImageInputParams[];
	const references: string[] = [];
	for (const [idx, p] of inputs.entries()) {
		references.push(await readImageInput(ctx, i, p, `'Input Images' item ${idx + 1}`));
	}
	const provider = parseProviderOptions(options.providerOptions);
	if (provider.issue) throw issueError(ctx, i, provider.issue);
	const request: ImageRequest = { model, prompt, options, references, providerOptions: provider.options };
	if (typeof options.maskBinaryProperty === 'string' && options.maskBinaryProperty) {
		request.mask = await binaryDataUrl(ctx, i, options.maskBinaryProperty);
	}
	if (typeof options.markupBinaryProperty === 'string' && options.markupBinaryProperty) {
		request.markup = await binaryDataUrl(ctx, i, options.markupBinaryProperty);
	}

	const caps = (await findCatalogModel(ctx, 'image', model))?.image_capabilities;
	const issue = imageCapsError(caps, request, model) ?? imageFormatError(caps, options, model);
	if (issue) throw issueError(ctx, i, issue);

	let images: GeneratedImage[];
	let base: IDataObject;
	if (caps?.endpoint === CHAT_ENDPOINT) {
		const response = await hubrisRequest(ctx, {
			method: 'POST',
			path: '/chat/completions',
			body: buildChatImageBody(request),
		});
		const choice = ((response.choices as IDataObject[] | undefined) ?? [])[0] ?? {};
		const message = (choice.message as IDataObject | undefined) ?? {};
		images = chatImages(message.images);
		base = withCostRub({
			model: response.model ?? model,
			created: response.created,
			usage: response.usage,
			text: typeof message.content === 'string' ? message.content : '',
		});
	} else {
		const response = await hubrisRequest(ctx, {
			method: 'POST',
			path: '/images/generations',
			body: buildImageBody(request),
		});
		images = (response.data as GeneratedImage[] | undefined) ?? [];
		base = withCostRub({ model, created: response.created, usage: response.usage });
	}
	if (!images.length) {
		throw issueError(ctx, i, {
			message: `${model} returned no images`,
			description: 'Run the node again, or change the prompt or the model.',
		});
	}

	const prepared = await Promise.all(
		images.map(async (img, idx) => {
			const buffer = Buffer.from(img.b64_json ?? '', 'base64');
			const { mime, ext } = imageMimeOf(buffer, img.media_type);
			return {
				idx,
				revised_prompt: img.revised_prompt ?? null,
				binary: await ctx.helpers.prepareBinaryData(buffer, `hubris-image-${idx + 1}.${ext}`, mime),
			};
		}),
	);

	if (separate) {
		return prepared.map((p) => ({
			json: { ...base, index: p.idx, revised_prompt: p.revised_prompt },
			binary: { [field]: p.binary },
			pairedItem: { item: i },
		}));
	}
	const binary: IBinaryKeyData = {};
	for (const p of prepared) {
		binary[prepared.length === 1 ? field : `${field}_${p.idx}`] = p.binary;
	}
	return [{ json: { ...base, count: prepared.length }, binary, pairedItem: { item: i } }];
};

/** Images of a chat answer (`message.images[].image_url.url` data URLs) in the Image API shape. */
export function chatImages(raw: unknown): GeneratedImage[] {
	if (!Array.isArray(raw)) return [];
	const out: GeneratedImage[] = [];
	for (const img of raw as Array<{ image_url?: { url?: string } }>) {
		const match = /^data:([^;]+);base64,(.+)$/.exec(img?.image_url?.url ?? '');
		if (match) out.push({ media_type: match[1], b64_json: match[2] });
	}
	return out;
}
