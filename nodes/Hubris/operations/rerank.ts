import type { IDataObject } from 'n8n-workflow';
import { hubrisRequest } from '../lib/api';
import { withCostRub } from '../lib/cost';
import { issueError } from '../lib/issue';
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
				return { error: "'Documents' starts with [ but is not a valid JSON array" };
			}
		} else {
			list = trimmed
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter(Boolean);
		}
	}
	if (!Array.isArray(list)) return { error: "'Documents' must be a list" };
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
			return { error: `'Documents' item ${idx + 1} must be a string or an object with 'text' or 'image'` };
		}
	}
	if (!documents.length) return { error: "'Documents' is empty" };
	if (documents.length > MAX_DOCUMENTS) {
		return { error: `'Documents' has ${documents.length} documents, the limit is ${MAX_DOCUMENTS}` };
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
		throw issueError(ctx, i, {
			message: parsed.error,
			description:
				'Put one document per line, or a JSON array of strings or objects like {"text": "…"}.',
		});
	}
	if (parsed.documents.some((d) => typeof d === 'object' && d.image)) {
		const caps = (await findCatalogModel(ctx, 'rerank', model))?.rerank_capabilities;
		if (caps?.inputs && !caps.inputs.includes('image')) {
			throw issueError(ctx, i, {
				message: `${model} ranks text only, and 'Documents' has images`,
				description: "Remove 'image' from the documents, or pick a model marked 'text and images' in the 'Model' list.",
			});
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
