import { describe, expect, it } from 'vitest';
import {
	buildEmbeddingInput,
	embeddingCapsError,
	embeddingSizeError,
	mediaKindError,
	mediaMimeOf,
	parseEmbeddingInput,
} from '../nodes/Hubris/operations/embeddings';
import { capabilityLabel } from '../nodes/Hubris/lib/models';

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
			"'Input' is a batch, which does not go with 'Input Images' or 'Input Media'",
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

describe('Input Media: audio, video, documents', () => {
	const media = [
		{ kind: 'audio' as const, dataUrl: 'data:audio/wav;base64,UklG' },
		{ kind: 'video' as const, dataUrl: 'data:video/mp4;base64,AAAA' },
		{ kind: 'file' as const, dataUrl: 'data:application/pdf;base64,JVBE' },
	];

	it('sends input_audio, input_video and input_file parts with data URLs', () => {
		expect(buildEmbeddingInput('meeting', [], media).input).toEqual([
			{
				content: [
					{ type: 'text', text: 'meeting' },
					{ type: 'input_audio', input_audio: { data: 'data:audio/wav;base64,UklG' } },
					{ type: 'input_video', input_video: { data: 'data:video/mp4;base64,AAAA' } },
					{ type: 'input_file', input_file: { data: 'data:application/pdf;base64,JVBE' } },
				],
			},
		]);
	});

	it('checks each kind against embedding_capabilities.inputs', () => {
		expect(embeddingCapsError({ inputs: ['text', 'image'] }, 0, 'cohere/embed-v4', [media[0]])).toEqual({
			message: "cohere/embed-v4 does not take audio in 'Input Media'",
			description: "Remove the audio (1 item), or pick a model marked 'audio' in the 'Model' list.",
		});
		expect(embeddingCapsError({ inputs: ['text', 'image', 'file', 'audio', 'video'] }, 1, 'google/gemini-embedding-2', media)).toBeUndefined();
	});

	it('counts inline files against 35 MB of base64, but not image links', () => {
		const big = { kind: 'video' as const, dataUrl: `data:video/mp4;base64,${'A'.repeat(36 * 1024 * 1024)}` };
		expect(embeddingSizeError([], [big])?.message).toBe("'Input Images' and 'Input Media' are over 35 MB together in base64");
		const half = `data:image/png;base64,${'A'.repeat(18 * 1024 * 1024)}`;
		expect(embeddingSizeError([half, half], [])).toBeDefined();
		expect(embeddingSizeError([half, 'https://example.com/a.jpg'], [])).toBeUndefined();
	});

	it('cleans the MIME type and falls back to the file extension', () => {
		expect(mediaMimeOf('audio', { mimeType: 'audio/ogg; codecs=opus' })).toBe('audio/ogg');
		expect(mediaMimeOf('file', { mimeType: 'application/octet-stream', fileName: 'contract.PDF' })).toBe('application/pdf');
		expect(mediaMimeOf('video', { fileName: 'clip.webm' })).toBe('video/webm');
		expect(mediaMimeOf('audio', { fileName: 'voice.webm' })).toBe('audio/webm');
		expect(mediaMimeOf('video', {})).toBe('video/mp4');
	});

	it('refuses a file whose type belongs to another kind', () => {
		expect(mediaKindError('audio', 'application/pdf', 0)).toEqual({
			message: "'Input Media' item 1 is a application/pdf file, not audio",
			description: "Set 'Content' to Document for this item.",
		});
		expect(mediaKindError('file', 'video/mp4', 1)?.description).toBe("Set 'Content' to Video for this item.");
		expect(mediaKindError('audio', 'audio/mpeg', 0)).toBeUndefined();
	});
});

describe('embedding model labels', () => {
	it('marks images, audio, video and documents', () => {
		expect(capabilityLabel({ id: 'google/gemini-embedding-2', embedding_capabilities: { inputs: ['text', 'image', 'file', 'audio', 'video'] } })).toBe(
			'text and images · audio · video · documents',
		);
		expect(capabilityLabel({ id: 'openai/text-embedding-3-small', embedding_capabilities: { inputs: ['text'] } })).toBeUndefined();
	});
});
