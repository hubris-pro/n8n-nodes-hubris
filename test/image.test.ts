import { describe, expect, it } from 'vitest';
import { imageMimeOf } from '../nodes/Hubris/lib/binary';
import {
	buildChatImageBody,
	buildImageBody,
	chatImages,
	imageCapsError,
	imageFormatError,
	imageProviderPart,
} from '../nodes/Hubris/operations/image';

const ref = 'data:image/png;base64,AA==';

describe('buildImageBody', () => {
	it('sends input references, options, mask and markup', () => {
		expect(
			buildImageBody({
				model: 'black-forest-labs/flux-3-1-image',
				prompt: 'Blue hat',
				options: { aspect_ratio: '1:1', quality: 'high', background: '', output_compression: 100, seed: 0 },
				references: [ref, 'https://example.com/b.jpg'],
				mask: 'data:image/png;base64,MASK',
			}),
		).toEqual({
			model: 'black-forest-labs/flux-3-1-image',
			prompt: 'Blue hat',
			response_format: 'b64_json',
			aspect_ratio: '1:1',
			quality: 'high',
			input_references: [
				{ type: 'image_url', image_url: { url: ref } },
				{ type: 'image_url', image_url: { url: 'https://example.com/b.jpg' } },
			],
			provider: { options: { 'black-forest-labs': { mask: 'data:image/png;base64,MASK' } } },
		});
	});

	it('puts a markup next to the input image', () => {
		const body = buildImageBody({
			model: 'openai/gpt-image-2.6-flare',
			prompt: 'p',
			options: { output_format: 'png', output_compression: 80, n: 2 },
			references: [ref],
			markup: 'data:image/png;base64,MK',
		});
		expect(body.markup).toEqual({ type: 'image_url', image_url: { url: 'data:image/png;base64,MK' } });
		expect(body.output_compression).toBe(80);
		expect(body.n).toBe(2);
	});
});

describe('buildChatImageBody', () => {
	it('sends the prompt with images to chat and size to image_config', () => {
		expect(
			buildChatImageBody({
				model: 'google/gemini-nano-banana-3',
				prompt: 'Sunset',
				options: { aspect_ratio: '16:9', resolution: '2K' },
				references: [ref],
			}),
		).toEqual({
			model: 'google/gemini-nano-banana-3',
			modalities: ['image', 'text'],
			messages: [
				{
					role: 'user',
					content: [
						{ type: 'text', text: 'Sunset' },
						{ type: 'image_url', image_url: { url: ref } },
					],
				},
			],
			stream: false,
			image_config: { aspect_ratio: '16:9', image_size: '2K' },
		});
	});

	it('sends a plain prompt without images or config', () => {
		const body = buildChatImageBody({ model: 'm', prompt: 'Cat', options: {}, references: [] });
		expect(body.messages).toEqual([{ role: 'user', content: 'Cat' }]);
		expect(body.image_config).toBeUndefined();
	});
});

describe('imageCapsError', () => {
	const flux = {
		input_references: { min: 0, max: 10 },
		region_edit: 'mask' as const,
		endpoint: '/v1/images/generations',
	};

	it('requires images for edit-only models', () => {
		expect(
			imageCapsError({ input_references: { min: 1, max: 8 } }, { references: [] }, 'krea/k3-edit'),
		).toEqual({
			message: "krea/k3-edit needs at least 1 image in 'Input Images'",
			description: "Add the picture to work on in 'Input Images'.",
		});
	});

	it('refuses more images than the model takes', () => {
		expect(
			imageCapsError({ input_references: { min: 0, max: 1 } }, { references: [ref, ref, ref] }, 'recraft/recraft-v4'),
		).toEqual({
			message: "recraft/recraft-v4 takes up to 1 image in 'Input Images', got 3",
			description: "Remove 2 images from 'Input Images'.",
		});
	});

	it('refuses images for models without input', () => {
		expect(imageCapsError({}, { references: [ref] }, 'recraft/recraft-v2')?.message).toBe(
			"recraft/recraft-v2 does not take 'Input Images'",
		);
	});

	it('allows a mask only where the model edits by mask, and only with a source', () => {
		expect(imageCapsError(flux, { references: [ref], mask: 'm' }, 'f')).toBeUndefined();
		expect(imageCapsError(flux, { references: [ref], markup: 'm' }, 'f')?.message).toBe(
			"f does not take 'Markup Binary Field'",
		);
		expect(imageCapsError(flux, { references: [], mask: 'm' }, 'f')?.message).toBe(
			"'Mask Binary Field' needs a source picture",
		);
	});

	it('skips checks for models missing from the catalog', () => {
		expect(imageCapsError(undefined, { references: [ref, ref] }, 'x')).toBeUndefined();
	});
});

describe('chatImages and imageMimeOf', () => {
	it('turns chat data URLs into images with their type', () => {
		expect(chatImages([{ image_url: { url: 'data:image/jpeg;base64,/9j/' } }, {}])).toEqual([
			{ media_type: 'image/jpeg', b64_json: '/9j/' },
		]);
		expect(chatImages(undefined)).toEqual([]);
	});

	it('prefers media_type, so vector images keep .svg', () => {
		expect(imageMimeOf(Buffer.from('<svg/>'), 'image/svg+xml')).toEqual({
			mime: 'image/svg+xml',
			ext: 'svg',
		});
		expect(imageMimeOf(Buffer.from([0xff, 0xd8, 0xff]))).toEqual({ mime: 'image/jpeg', ext: 'jpg' });
	});
});

describe('image provider options', () => {
	it('sends provider options under the vendor of the model', () => {
		expect(
			buildImageBody({
				model: 'openai/gpt-image-2.6-flare',
				prompt: 'p',
				options: {},
				references: [],
				providerOptions: { moderation: 'low' },
			}).provider,
		).toEqual({ options: { openai: { moderation: 'low' } } });
	});

	it('merges the FLUX mask with provider options instead of replacing them', () => {
		expect(
			imageProviderPart({
				model: 'black-forest-labs/flux-3-1-image',
				mask: 'data:image/png;base64,iVBO',
				providerOptions: { safety_tolerance: 4, mask: 'ignored' },
			}),
		).toEqual({ options: { 'black-forest-labs': { safety_tolerance: 4, mask: 'data:image/png;base64,iVBO' } } });
		expect(imageProviderPart({ model: 'black-forest-labs/flux-3-1-image', mask: 'data:m' })).toEqual({
			options: { 'black-forest-labs': { mask: 'data:m' } },
		});
		expect(imageProviderPart({ model: 'recraft/recraft-v3' })).toBeUndefined();
	});

	it('refuses provider options on models that draw in chat', () => {
		expect(
			imageCapsError({ endpoint: '/v1/chat/completions' }, { references: [], providerOptions: { x: 1 } }, 'google/gemini-3-pro-image'),
		).toEqual({
			message: "'Provider Options' is not available for google/gemini-3-pro-image, which draws in chat",
			description: "Clear 'Provider Options', or pick a model not marked 'draws in chat'.",
		});
	});
});

describe('GIF frames and output format', () => {
	const gpt = { endpoint: '/v1/images/generations', output_format: ['png', 'jpeg', 'webp', 'gif'] };
	it('sends frame_count and frame_duration_ms with GIF output', () => {
		const body = buildImageBody({
			model: 'openai/gpt-image-2.6-flare',
			prompt: 'p',
			options: { output_format: 'gif', frame_count: 8, frame_duration_ms: 120 },
			references: [],
		});
		expect(body).toMatchObject({ output_format: 'gif', frame_count: 8, frame_duration_ms: 120 });
		expect(buildImageBody({ model: 'm', prompt: 'p', options: { frame_count: 0 }, references: [] })).not.toHaveProperty('frame_count');
	});

	it('needs GIF output and the API ranges for frames', () => {
		expect(imageFormatError(gpt, { frame_count: 8 }, 'm')).toEqual({
			message: "'Frame Count' works only with 'Output Format' GIF",
			description: "Set 'Output Format' to GIF, or clear 'Frame Count'.",
		});
		expect(imageFormatError(gpt, { output_format: 'gif', frame_count: 1 }, 'm')?.message).toBe("'Frame Count' 1 is out of range");
		expect(imageFormatError(gpt, { output_format: 'gif', frame_duration_ms: 10 }, 'm')?.description).toBe('Use a value from 20 to 2000.');
		expect(imageFormatError(gpt, { output_format: 'gif', frame_count: 64, frame_duration_ms: 2000 }, 'm')).toBeUndefined();
	});

	it('refuses an output format the model does not list', () => {
		expect(imageFormatError({ output_format: ['jpeg', 'png'] }, { output_format: 'gif' }, 'black-forest-labs/flux-3-1-image')).toEqual({
			message: "'Output Format' gif is not available for black-forest-labs/flux-3-1-image",
			description: 'Pick a model that lists GIF, e.g. openai/gpt-image-2.6-flare, or another format.',
		});
		expect(imageFormatError({ output_format: ['jpeg', 'png'] }, { output_format: 'webp' }, 'm')?.description).toBe(
			'Choose one of: jpeg, png, or Model Default.',
		);
		expect(imageFormatError({ output_format: [] }, { output_format: 'gif', frame_count: 4 }, 'google/imagen')?.message).toBe(
			"'Output Format' gif is not available for google/imagen",
		);
		expect(
			imageFormatError({ endpoint: '/v1/chat/completions', output_format: ['png', 'gif'] }, { frame_count: 4 }, 'openai/gpt-5.4-image-2')?.message,
		).toBe('openai/gpt-5.4-image-2 draws in chat and makes no animated GIF');
		expect(imageFormatError({ output_format: [] }, { output_format: 'webp' }, 'm')).toBeUndefined();
		expect(imageFormatError(undefined, { output_format: 'webp' }, 'm')).toBeUndefined();
	});
});
