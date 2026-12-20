import { describe, expect, it } from 'vitest';
import type { IDataObject } from 'n8n-workflow';
import {
	generate,
	idempotencyKeyError,
	providerPart,
	referenceParts,
	videoProviderOptionsError,
	videoReferencesError,
} from '../nodes/Hubris/operations/video';
import { parseProviderOptions } from '../nodes/Hubris/lib/provider-options';
import { fakeCtx, path } from './fake-ctx';
import type { SentRequest } from './fake-ctx';

const video = { kind: 'video' as const, url: 'https://example.com/source.mp4' };
const photo = { kind: 'image' as const, url: 'data:image/jpeg;base64,/9j/' };

describe('referenceParts', () => {
	it('builds video_url and image_url items', () => {
		expect(referenceParts([video, photo])).toEqual([
			{ type: 'video_url', video_url: { url: 'https://example.com/source.mp4' } },
			{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/' } },
		]);
	});
});

describe('videoReferencesError', () => {
	it('applies the API limits: 4 items, one video, video by https only', () => {
		expect(videoReferencesError(undefined, [photo, photo, photo, photo, photo], 0, 'm')).toEqual({
			message: "'Input References' has 5 items, the limit is 4",
			description: 'Remove 1 reference.',
		});
		expect(videoReferencesError(undefined, [video, video], 0, 'm')?.message).toBe(
			"'Input References' has 2 videos, the limit is 1",
		);
		expect(
			videoReferencesError(undefined, [{ kind: 'video', url: 'data:video/mp4;base64,AA' }], 0, 'm')
				?.message,
		).toBe("'Input References': a video must be an https:// link");
	});

	it('refuses a kind of reference the model does not take', () => {
		expect(videoReferencesError({ input_references: [] }, [video], 0, 'google/veo-3.1')?.message).toBe(
			"google/veo-3.1 does not take a reference video in 'Input References'",
		);
	});

	it('requires the source the model cannot work without', () => {
		const upscale = { input_references: ['video'], required_input: ['video'] };
		expect(videoReferencesError(upscale, [], 0, 'black-forest-labs/flux-video-upscale')).toEqual({
			message: 'black-forest-labs/flux-video-upscale needs a source video',
			description: "Add the source video as an https:// link in 'Input References'.",
		});
		expect(videoReferencesError(upscale, [video], 0, 'x')).toBeUndefined();
	});

	it('accepts a first frame as the required image', () => {
		const caps = { input_references: [], frame_images: ['first_frame'], required_input: ['image'] };
		expect(videoReferencesError(caps, [], 1, 'tbc/mischief-1')).toBeUndefined();
		expect(videoReferencesError(caps, [], 0, 'tbc/mischief-1')?.description).toBe(
			"Add a photo in 'Input References', or set a first frame.",
		);
	});

	it('ignores required inputs the API cannot take, such as audio', () => {
		const avatar = { input_references: ['image'], required_input: ['image', 'audio'] };
		expect(videoReferencesError(avatar, [photo], 0, 'heygen/avatar-iv')).toBeUndefined();
	});
});

describe('provider options and idempotency key', () => {
	const heygen = { id: 'heygen/avatar-iv', allowed_passthrough_parameters: ['voice_id', 'voice_settings', 'fit'] };
	const route = (req: SentRequest) => {
		const p = path(req);
		if (p === '/models') return { body: { data: [{ id: 'heygen/avatar-iv', video_capabilities: { input_references: ['image'], required_input: ['image'] } }, { id: 'kwaivgi/kling-v3.0-pro', video_capabilities: {} }] } };
		if (p === '/videos/models') return { body: { data: [heygen, { id: 'kwaivgi/kling-v3.0-pro', allowed_passthrough_parameters: [] }] } };
		if (p === '/videos' && req.method === 'POST') return { statusCode: 202, body: { id: 'vid-1', status: 'pending' } };
		return undefined;
	};
	const avatar = (options: IDataObject) =>
		fakeCtx(
			{
				model: { mode: 'id', value: 'heygen/avatar-iv' },
				prompt: 'Hello',
				inputReferences: { items: [{ kind: 'image', source: 'url', url: 'https://example.com/face.jpg' }] },
				options,
			},
			route,
		);

	it('sends provider.options.<vendor>.parameters and the Idempotency-Key header', async () => {
		const { ctx, sent } = avatar({ providerOptions: '{"voice_id": "v-1", "fit": "cover"}', idempotencyKey: ' row-42 ' });
		const out = await generate(ctx, 0);
		const post = sent.find((r) => r.method === 'POST')!;
		expect(post.body).toEqual({
			model: 'heygen/avatar-iv',
			prompt: 'Hello',
			input_references: [{ type: 'image_url', image_url: { url: 'https://example.com/face.jpg' } }],
			provider: { options: { heygen: { parameters: { voice_id: 'v-1', fit: 'cover' } } } },
		});
		expect(post.headers?.['Idempotency-Key']).toBe('row-42');
		expect(out[0].json).toEqual({ id: 'vid-1', status: 'pending' });
	});

	it('refuses a key the model does not take, before POST /videos', async () => {
		const { ctx, sent } = avatar({ providerOptions: { voice_id: 'v', seed: 1 } });
		await expect(generate(ctx, 0)).rejects.toThrow("'Provider Options' key 'seed' is not available for heygen/avatar-iv");
		expect(sent.some((r) => r.method === 'POST')).toBe(false);
	});

	it('asks for voice_id on HeyGen avatars even without provider options', async () => {
		const { ctx } = avatar({});
		await expect(generate(ctx, 0)).rejects.toThrow("heygen/avatar-iv needs 'voice_id' in 'Provider Options'");
	});

	it('does not call GET /videos/models or send provider without options', async () => {
		const { ctx, sent } = fakeCtx({ model: { value: 'kwaivgi/kling-v3.0-pro' }, prompt: 'Sea', options: { providerOptions: '{}' } }, route);
		await generate(ctx, 0);
		expect(sent.map(path)).toEqual(['/models', '/videos']);
		expect(sent[1].body).not.toHaveProperty('provider');
		expect(sent[1].headers).not.toHaveProperty('Idempotency-Key');
	});

	it('checks JSON, objects, empty allow lists and key length', () => {
		expect(parseProviderOptions('{oops').issue?.message).toBe("'Provider Options' is not valid JSON");
		expect(parseProviderOptions('[1]').issue?.message).toBe("'Provider Options' must be a JSON object");
		expect(parseProviderOptions('  ')).toEqual({});
		expect(videoProviderOptionsError([], { x: 1 }, 'kwaivgi/kling-v3.0-pro')?.message).toBe(
			"kwaivgi/kling-v3.0-pro takes no 'Provider Options'",
		);
		expect(videoProviderOptionsError(undefined, { x: 1 }, 'new/model')).toBeUndefined();
		expect(idempotencyKeyError('k'.repeat(256))?.message).toBe("'Idempotency Key' has 256 characters, the limit is 255");
		expect(providerPart('black-forest-labs/flux-video-edit', { safety_tolerance: 2 })).toEqual({
			options: { 'black-forest-labs': { parameters: { safety_tolerance: 2 } } },
		});
	});
});
