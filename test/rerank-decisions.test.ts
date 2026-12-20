import { describe, expect, it } from 'vitest';
import { parseDecisionQuestions, parseDecisionState } from '../nodes/Hubris/operations/decisions';
import { buildRerankBody, parseRerankDocuments } from '../nodes/Hubris/operations/rerank';

describe('parseRerankDocuments', () => {
	it('takes one document per line', () => {
		expect(parseRerankDocuments('Top up by QR\n\n Refunds \n')).toEqual({
			documents: ['Top up by QR', 'Refunds'],
		});
	});

	it('takes a JSON array of strings and objects', () => {
		expect(
			parseRerankDocuments('["a", {"text": "b"}, {"text": "c", "image": "https://x/i.png"}]'),
		).toEqual({ documents: ['a', { text: 'b' }, { text: 'c', image: 'https://x/i.png' }] });
	});

	it('refuses broken JSON, wrong items, empty and oversized lists', () => {
		expect(parseRerankDocuments('[1,').error).toMatch(/not valid JSON/);
		expect(parseRerankDocuments('[1]').error).toMatch(/Document 1/);
		expect(parseRerankDocuments('').error).toMatch(/at least one/);
		expect(parseRerankDocuments(Array.from({ length: 1001 }, () => 'd')).error).toMatch(/1000/);
	});
});

describe('buildRerankBody', () => {
	it('sends top_n only when set', () => {
		expect(buildRerankBody('cohere/rerank-v3.5', 'q', ['a', 'b'], 2)).toEqual({
			model: 'cohere/rerank-v3.5',
			query: 'q',
			documents: ['a', 'b'],
			top_n: 2,
		});
		expect(buildRerankBody('m', 'q', ['a'], 0)).not.toHaveProperty('top_n');
	});
});

describe('decisions', () => {
	it('sends JSON state as JSON and other text as text', () => {
		expect(parseDecisionState('{"lead": "Acme"}')).toEqual({ lead: 'Acme' });
		expect(parseDecisionState('Payment fails for three days')).toBe('Payment fails for three days');
		expect(parseDecisionState('{not json')).toBe('{not json');
	});

	it('validates question types', () => {
		expect(parseDecisionQuestions('{"u": {"type": "noul", "instructions": "Urgent?"}}')).toEqual({
			questions: { u: { type: 'noul', instructions: 'Urgent?' } },
		});
		expect(parseDecisionQuestions('{"u": {"type": "yesno"}}').error).toMatch(/noul, choice or score/);
		expect(parseDecisionQuestions('[]').error).toMatch(/JSON object/);
		expect(parseDecisionQuestions('{}').error).toMatch(/at least one/);
		expect(parseDecisionQuestions('{').error).toMatch(/valid JSON/);
	});
});
