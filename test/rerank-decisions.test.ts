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
		expect(parseRerankDocuments('[1,').error).toMatch(/not a valid JSON array/);
		expect(parseRerankDocuments('[1]').error).toBe("'Documents' item 1 must be a string or an object with 'text' or 'image'");
		expect(parseRerankDocuments('').error).toBe("'Documents' is empty");
		expect(parseRerankDocuments(Array.from({ length: 1001 }, () => 'd')).error).toBe("'Documents' has 1001 documents, the limit is 1000");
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
		expect(parseDecisionQuestions('{"u": {"type": "yesno"}}').error).toBe("'Questions' item 'u' has an unknown type");
		expect(parseDecisionQuestions('[]').error).toBe("'Questions' must be a JSON object");
		expect(parseDecisionQuestions('{}').error).toBe("'Questions' is empty");
		expect(parseDecisionQuestions('{').error).toBe("'Questions' is not valid JSON");
	});
});
