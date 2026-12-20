import type { IDataObject } from 'n8n-workflow';
import { hubrisRequest } from '../lib/api';
import { withCostRub } from '../lib/cost';
import { issueError } from '../lib/issue';
import type { Issue } from '../lib/issue';
import { findCatalogModel, getModelId } from '../lib/models';
import type { EmbeddingCapabilities } from '../lib/models';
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

/**
 * `input` of POST /embeddings. With images it is one multimodal item, `{ content: [...] }`
 * with a `text` part and `image_url` parts, which the model turns into one vector.
 */
export function buildEmbeddingInput(
	input: string | string[],
	images: string[],
): { input: string | string[] | IDataObject[]; issue?: undefined } | { input?: undefined; issue: Issue } {
	if (!images.length) {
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
				message: "'Input' is a batch, which does not go with 'Input Images'",
				description: 'Use one text per item with images: each n8n item gets its own vector.',
			},
		};
	}
	const content: IDataObject[] = [];
	if (input.trim()) content.push({ type: 'text', text: input });
	for (const url of images) content.push({ type: 'image_url', image_url: { url } });
	return { input: [{ content }] };
}

/** Images are refused before the request on models whose `embedding_capabilities.inputs` lack them. */
export function embeddingCapsError(
	caps: EmbeddingCapabilities | undefined,
	imageCount: number,
	modelId: string,
): Issue | undefined {
	if (!caps?.inputs || !imageCount || caps.inputs.includes('image')) return undefined;
	return {
		message: `${modelId} does not take 'Input Images'`,
		description: "Remove the images, or pick a model marked 'text and images' in the 'Model' list.",
	};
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
	const built = buildEmbeddingInput(parsed.input as string | string[], images);
	if (built.issue) throw issueError(ctx, i, built.issue);
	if (images.length) {
		const caps = (await findCatalogModel(ctx, 'embeddings', model))?.embedding_capabilities;
		const issue = embeddingCapsError(caps, images.length, model);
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
