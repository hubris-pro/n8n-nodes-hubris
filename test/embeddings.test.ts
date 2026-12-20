import { describe, expect, it } from 'vitest';
import { buildEmbeddingInput, embeddingCapsError, parseEmbeddingInput } from '../nodes/Hubris/operations/embeddings';

describe('parseEmbeddingInput', () => {
	it('returns plain text as-is', () => {
		expect(parseEmbeddingInput('plain text')).toEqual({ input: 'plain text' });
	});

	it('parses a JSON array of strings as a batch', () => {
		expect(parseEmbeddingInput('["a", "b"]')).toEqual({ input: ['a', 'b'] });
	});

	it('rejects arrays with non-string items', () => {
		expect(parseEmbeddingInput('[1, "b"]').error).toMatch(/strings/);
	});

	it('treats text that merely starts with a bracket as plain text', () => {
		expect(parseEmbeddingInput('[not json')).toEqual({ input: '[not json' });
	});
});

describe('buildEmbeddingInput', () => {
	it('keeps text and batches as they are without images', () => {
		expect(buildEmbeddingInput('hello', [])).toEqual({ input: 'hello' });
		expect(buildEmbeddingInput(['a', 'b'], [])).toEqual({ input: ['a', 'b'] });
	});

	it('makes one multimodal item from text and images', () => {
		expect(buildEmbeddingInput('red sneakers', ['data:image/png;base64,iVBO', 'https://example.com/a.jpg'])).toEqual({
			input: [
				{
					content: [
						{ type: 'text', text: 'red sneakers' },
						{ type: 'image_url', image_url: { url: 'data:image/png;base64,iVBO' } },
						{ type: 'image_url', image_url: { url: 'https://example.com/a.jpg' } },
					],
				},
			],
		});
	});

	it('sends images alone when the text is empty', () => {
		expect(buildEmbeddingInput('  ', ['https://example.com/a.jpg']).input).toEqual([
			{ content: [{ type: 'image_url', image_url: { url: 'https://example.com/a.jpg' } }] },
		]);
	});

	it('refuses a batch with images, and nothing at all', () => {
		expect(buildEmbeddingInput(['a', 'b'], ['https://x/a.jpg']).issue?.message).toBe(
			"'Input' is a batch, which does not go with 'Input Images'",
		);
		expect(buildEmbeddingInput('', []).issue?.message).toBe("'Input' is empty");
	});
});

describe('embeddingCapsError', () => {
	it('refuses images on a text-only model, per embedding_capabilities.inputs', () => {
		expect(embeddingCapsError({ inputs: ['text'] }, 1, 'openai/text-embedding-3-small')).toEqual({
			message: "openai/text-embedding-3-small does not take 'Input Images'",
			description: "Remove the images, or pick a model marked 'text and images' in the 'Model' list.",
		});
		expect(embeddingCapsError({ inputs: ['text', 'image'] }, 2, 'cohere/embed-v4')).toBeUndefined();
		expect(embeddingCapsError(undefined, 1, 'm')).toBeUndefined();
	});
});
