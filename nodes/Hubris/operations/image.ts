import type { IBinaryKeyData, IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { hubrisRequest } from '../lib/api';
import { dataUrlFromBinary, imageMimeOf } from '../lib/binary';
import { withCostRub } from '../lib/cost';
import { findCatalogModel, getModelId } from '../lib/models';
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
	if (r.references.length) body.input_references = r.references.map(imagePart);
	if (r.markup) body.markup = imagePart(r.markup);
	if (r.mask) {
		body.provider = { options: { 'black-forest-labs': { mask: r.mask } } };
	}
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

/** Input image count, mask and markup checked against the model's `image_capabilities`. */
export function imageCapsError(
	caps: ImageCapabilities | undefined,
	r: Pick<ImageRequest, 'references' | 'mask' | 'markup'>,
	modelId: string,
): string | undefined {
	if (!caps) return undefined;
	const count = r.references.length;
	const refs = caps.input_references;
	if (!refs || refs.max === 0) {
		if (count) return `${modelId} does not accept input images`;
	} else {
		if (count < refs.min) {
			return `${modelId} needs at least ${refs.min} input image${refs.min > 1 ? 's' : ''}`;
		}
		if (count > refs.max) {
			return `${modelId} accepts up to ${refs.max} input image${refs.max > 1 ? 's' : ''}, got ${count}`;
		}
	}
	if (r.mask && caps.region_edit !== 'mask') {
		return `${modelId} does not take a mask. Region edit by mask works with models marked "region edit: mask".`;
	}
	if (r.markup && caps.region_edit !== 'markup') {
		return `${modelId} does not take a markup. Region edit by markup works with models marked "region edit: markup".`;
	}
	if ((r.mask || r.markup) && count === 0) {
		return 'A mask or markup needs the source picture in Input Images';
	}
	if (caps.endpoint === CHAT_ENDPOINT && (r.mask || r.markup)) {
		return `${modelId} draws in chat and does not take a mask or markup`;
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
			throw new NodeOperationError(ctx.getNode(), `${label}: the URL must start with https://`, {
				itemIndex: i,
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
		references.push(await readImageInput(ctx, i, p, `Input image ${idx + 1}`));
	}
	const request: ImageRequest = { model, prompt, options, references };
	if (typeof options.maskBinaryProperty === 'string' && options.maskBinaryProperty) {
		request.mask = await binaryDataUrl(ctx, i, options.maskBinaryProperty);
	}
	if (typeof options.markupBinaryProperty === 'string' && options.markupBinaryProperty) {
		request.markup = await binaryDataUrl(ctx, i, options.markupBinaryProperty);
	}

	const caps = (await findCatalogModel(ctx, 'image', model))?.image_capabilities;
	const error = imageCapsError(caps, request, model);
	if (error) throw new NodeOperationError(ctx.getNode(), error, { itemIndex: i });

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
		throw new NodeOperationError(ctx.getNode(), 'The API returned no images', { itemIndex: i });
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
