import type { IDataObject } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { hubrisRequest } from '../lib/api';
import { withCostRub } from '../lib/cost';
import { findCatalogModel, getModelId } from '../lib/models';
import type { OperationHandler } from './types';

export type RerankDocument = string | { text?: string; image?: string };

const MAX_DOCUMENTS = 1000;

/**
 * Documents from the node field: a JSON array of strings, `{ text }` or `{ text, image }`
 * objects, or plain text with one document per line.
 */
export function parseRerankDocuments(
	raw: unknown,
): { documents: RerankDocument[]; error?: undefined } | { documents?: undefined; error: string } {
	let list: unknown = raw;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (trimmed.startsWith('[')) {
			try {
				list = JSON.parse(trimmed);
			} catch {
				return { error: 'Documents look like JSON but are not valid JSON' };
			}
		} else {
			list = trimmed
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter(Boolean);
		}
	}
	if (!Array.isArray(list)) return { error: 'Documents must be a list' };
	const documents: RerankDocument[] = [];
	for (const [idx, d] of list.entries()) {
		if (typeof d === 'string') {
			documents.push(d);
		} else if (d && typeof d === 'object' && (typeof d.text === 'string' || typeof d.image === 'string')) {
			const doc: { text?: string; image?: string } = {};
			if (typeof d.text === 'string') doc.text = d.text;
			if (typeof d.image === 'string') doc.image = d.image;
			documents.push(doc);
		} else {
			return { error: `Document ${idx + 1} must be a string or an object with "text" or "image"` };
		}
	}
	if (!documents.length) return { error: 'Add at least one document' };
	if (documents.length > MAX_DOCUMENTS) {
		return { error: `Rerank accepts up to ${MAX_DOCUMENTS} documents, got ${documents.length}` };
	}
	return { documents };
}

export function buildRerankBody(
	model: string,
	query: string,
	documents: RerankDocument[],
	topN?: number,
): IDataObject {
	const body: IDataObject = { model, query, documents: documents as IDataObject[] };
	if (typeof topN === 'number' && topN > 0) body.top_n = topN;
	return body;
}

export const rerank: OperationHandler = async (ctx, i) => {
	const model = getModelId(ctx, i);
	const query = ctx.getNodeParameter('query', i) as string;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const parsed = parseRerankDocuments(ctx.getNodeParameter('documents', i));
	if (!parsed.documents) {
		throw new NodeOperationError(ctx.getNode(), parsed.error, { itemIndex: i });
	}
	if (parsed.documents.some((d) => typeof d === 'object' && d.image)) {
		const caps = (await findCatalogModel(ctx, 'rerank', model))?.rerank_capabilities;
		if (caps?.inputs && !caps.inputs.includes('image')) {
			throw new NodeOperationError(
				ctx.getNode(),
				`${model} ranks text only. Pick a model marked "text and images" for image documents.`,
				{ itemIndex: i },
			);
		}
	}
	const body = buildRerankBody(model, query, parsed.documents, options.topN as number | undefined);
	const response = await hubrisRequest(ctx, { method: 'POST', path: '/rerank', body });
	return [
		{
			json: withCostRub({
				model: response.model,
				results: response.results,
				usage: response.usage,
			}),
			pairedItem: { item: i },
		},
	];
};
