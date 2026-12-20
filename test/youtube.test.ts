import { describe, expect, it } from 'vitest';
import { buildVideoTranscriptionBody, videoUrlError } from '../nodes/Hubris/operations/youtube';

describe('buildVideoTranscriptionBody', () => {
	it('sends url, mode and diarize for exact mode', () => {
		expect(buildVideoTranscriptionBody({ url: ' https://youtu.be/ITL6WqcV6sE ', mode: 'exact', diarize: true })).toEqual({
			url: 'https://youtu.be/ITL6WqcV6sE',
			mode: 'exact',
			diarize: true,
		});
	});

	it('leaves diarize out in fast mode and when off', () => {
		expect(buildVideoTranscriptionBody({ url: 'https://youtu.be/x', mode: 'fast', diarize: true })).toEqual({
			url: 'https://youtu.be/x',
			mode: 'fast',
		});
		expect(buildVideoTranscriptionBody({ url: 'https://youtu.be/x', mode: 'exact' })).not.toHaveProperty('diarize');
	});
});

describe('videoUrlError', () => {
	it('takes watch, youtu.be, shorts and live links', () => {
		for (const url of [
			'https://www.youtube.com/watch?v=ITL6WqcV6sE',
			'https://youtu.be/ITL6WqcV6sE',
			'https://youtube.com/shorts/abcdefghijk',
			'https://m.youtube.com/live/abcdefghijk',
			'youtube.com/watch?v=ITL6WqcV6sE',
			'https://www.youtube.com/embed/ITL6WqcV6sE',
			'https://www.youtu.be/ITL6WqcV6sE',
		]) {
			expect(videoUrlError(url)).toBeUndefined();
		}
	});

	it('refuses other links before the request', () => {
		expect(videoUrlError('https://vimeo.com/1')).toEqual({
			message: "'Video URL' is not a YouTube video link",
			description: 'Use a link like https://www.youtube.com/watch?v=…, https://youtu.be/…, /shorts/… or /live/….',
		});
		expect(videoUrlError('https://www.youtube.com/@channel')?.message).toMatch(/not a YouTube video link/);
		expect(videoUrlError('https://youtu.be/short')?.message).toMatch(/not a YouTube video link/);
	});
});
