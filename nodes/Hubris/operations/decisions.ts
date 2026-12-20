import type { IDataObject } from 'n8n-workflow';
import { hubrisRequest } from '../lib/api';
import { withCostRub } from '../lib/cost';
import { issueError } from '../lib/issue';
import { getModelId } from '../lib/models';
import type { OperationHandler } from './types';

/** State is sent as JSON when it parses as an object or array, otherwise as text. */
export function parseDecisionState(raw: unknown): unknown {
	if (typeof raw !== 'string') return raw;
	const trimmed = raw.trim();
	if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
		try {
			return JSON.parse(trimmed);
		} catch {
			// not JSON — send as text
		}
	}
	return raw;
}

const QUESTION_TYPES = new Set(['noul', 'choice', 'score']);

/** Validate the questions object: keys map to `{ type, instructions, criteria? }`. */
export function parseDecisionQuestions(
	raw: unknown,
): { questions: IDataObject; error?: undefined } | { questions?: undefined; error: string } {
	let value: unknown = raw;
	if (typeof raw === 'string') {
		try {
			value = JSON.parse(raw);
		} catch {
			return { error: "'Questions' is not valid JSON" };
		}
	}
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return { error: "'Questions' must be a JSON object" };
	}
	const entries = Object.entries(value as IDataObject);
	if (!entries.length) return { error: "'Questions' is empty" };
	for (const [key, q] of entries) {
		const type = (q as IDataObject | null)?.type;
		if (typeof type !== 'string' || !QUESTION_TYPES.has(type)) {
			return { error: `'Questions' item '${key}' has an unknown type` };
		}
	}
	return { questions: value as IDataObject };
}

export const ask: OperationHandler = async (ctx, i) => {
	const model = getModelId(ctx, i);
	const state = parseDecisionState(ctx.getNodeParameter('state', i));
	const parsed = parseDecisionQuestions(ctx.getNodeParameter('questions', i));
	if (!parsed.questions) {
		throw issueError(ctx, i, {
			message: parsed.error,
			description:
				'Use question keys mapped to {"type": "noul" | "choice" | "score", "instructions": "…", "criteria": …}. Choice needs criteria as an object of options, score as an array of levels.',
		});
	}
	const body: IDataObject = { model, state: state as IDataObject, questions: parsed.questions };
	const response = await hubrisRequest(ctx, { method: 'POST', path: '/decisions', body });
	return [
		{
			json: withCostRub({ model: response.model, answers: response.answers, usage: response.usage }),
			pairedItem: { item: i },
		},
	];
};
