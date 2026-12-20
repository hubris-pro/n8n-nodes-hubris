import { describe, expect, it } from 'vitest';
import { referenceParts, videoReferencesError } from '../nodes/Hubris/operations/video';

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
		expect(videoReferencesError(undefined, [photo, photo, photo, photo, photo], 0, 'm')).toMatch(/up to 4/);
		expect(videoReferencesError(undefined, [video, video], 0, 'm')).toMatch(/one video/);
		expect(
			videoReferencesError(undefined, [{ kind: 'video', url: 'data:video/mp4;base64,AA' }], 0, 'm'),
		).toMatch(/https/);
	});

	it('refuses a kind of reference the model does not take', () => {
		expect(videoReferencesError({ input_references: [] }, [video], 0, 'google/veo-3.1')).toBe(
			'google/veo-3.1 does not take a reference video',
		);
	});

	it('requires the source the model cannot work without', () => {
		const upscale = { input_references: ['video'], required_input: ['video'] };
		expect(videoReferencesError(upscale, [], 0, 'black-forest-labs/flux-video-upscale')).toMatch(
			/needs a source video/,
		);
		expect(videoReferencesError(upscale, [video], 0, 'x')).toBeUndefined();
	});

	it('accepts a first frame as the required image', () => {
		const caps = { input_references: [], frame_images: ['first_frame'], required_input: ['image'] };
		expect(videoReferencesError(caps, [], 1, 'tbc/mischief-1')).toBeUndefined();
		expect(videoReferencesError(caps, [], 0, 'tbc/mischief-1')).toMatch(/needs a source image/);
	});

	it('ignores required inputs the API cannot take, such as audio', () => {
		const avatar = { input_references: ['image'], required_input: ['image', 'audio'] };
		expect(videoReferencesError(avatar, [photo], 0, 'heygen/avatar-iv')).toBeUndefined();
	});
});
