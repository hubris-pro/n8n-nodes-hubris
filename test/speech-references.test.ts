import { describe, expect, it } from 'vitest';
import { buildSpeechBody, speechReferencesError, trackFieldNames } from '../nodes/Hubris/operations/audio';
import type { SpeechReference } from '../nodes/Hubris/operations/audio';
import { capabilityLabel } from '../nodes/Hubris/lib/models';
import type { CatalogModel } from '../nodes/Hubris/lib/models';

const seedAudio: CatalogModel = {
	id: 'bytedance-seed/seed-audio-1-5',
	input_modalities: ['text', 'image', 'audio', 'video'],
	supported_voices: ['v1', 'v2'],
	speech_capabilities: { response_formats: ['mp3', 'pcm'], voice_reference: { max: 3 } },
	pricing: {
		unit: 'unit',
		per_unit: [
			{ sku: 'Audio Output', price_rub: 18.94, unit: 'minute' },
			{ sku: 'Audio Output (video reference)', price_rub: 113.62, unit: 'minute' },
			{ sku: 'Audio Output (track separation)', price_rub: 6.32, unit: 'minute' },
		],
	},
};
const fish: CatalogModel = {
	id: 'fish-audio/s1',
	input_modalities: ['text'],
	speech_capabilities: { voice_reference: { max: 1 } },
	pricing: { unit: 'unit', per_unit: [{ sku: 'UTF-8 Bytes', price_rub: 1893.55, unit: 'm utf-8 bytes' }] },
};
const plain: CatalogModel = {
	id: 'microsoft/mai-voice-2-flash',
	supported_voices: ['en-US-Harper:MAI-Voice-2'],
	speech_capabilities: { voice_reference: null },
};
const sample = (url = 'data:audio/wav;base64,UklG', format = 'wav'): SpeechReference => ({ kind: 'audio', url, format });

describe('buildSpeechBody with references', () => {
	it('sends samples as input_references without a voice', () => {
		expect(
			buildSpeechBody({
				model: seedAudio.id,
				input: 'Hello',
				responseFormat: 'mp3',
				references: [
					sample(),
					{ kind: 'audio', url: 'https://example.com/voice.mp3' },
					{ kind: 'video', url: 'https://example.com/clip.mp4' },
				],
			}),
		).toEqual({
			model: seedAudio.id,
			input: 'Hello',
			response_format: 'mp3',
			input_references: [
				{ type: 'input_audio', input_audio: { data: 'data:audio/wav;base64,UklG' } },
				{ type: 'input_audio', input_audio: { url: 'https://example.com/voice.mp3' } },
				{ type: 'video_url', video_url: { url: 'https://example.com/clip.mp4' } },
			],
		});
	});

	it('sends an image reference and separate_tracks', () => {
		expect(
			buildSpeechBody({
				model: 'm',
				input: 'x',
				responseFormat: 'mp3',
				references: [{ kind: 'image', url: 'https://example.com/face.jpg' }],
			}).input_references,
		).toEqual([{ type: 'image_url', image_url: { url: 'https://example.com/face.jpg' } }]);
		expect(
			buildSpeechBody({ model: 'm', input: 'x', responseFormat: 'mp3', references: [sample()], separateTracks: true })
				.separate_tracks,
		).toBe(true);
	});

	it('still sends the voice when there are no samples', () => {
		expect(buildSpeechBody({ model: 'm', input: 'x', voice: 'v', responseFormat: 'mp3' })).toEqual({
			model: 'm',
			input: 'x',
			voice: 'v',
			response_format: 'mp3',
		});
	});
});

describe('speechReferencesError', () => {
	it('passes what the model takes', () => {
		expect(speechReferencesError(seedAudio, { references: [sample(), sample(), sample()] }, seedAudio.id)).toBeUndefined();
		expect(speechReferencesError(seedAudio, { references: [sample()], separateTracks: true }, seedAudio.id)).toBeUndefined();
		expect(
			speechReferencesError(seedAudio, { references: [{ kind: 'video', url: 'https://x/clip.mp4' }] }, seedAudio.id),
		).toBeUndefined();
		expect(speechReferencesError(plain, { voice: 'en-US-Harper:MAI-Voice-2' }, plain.id)).toBeUndefined();
	});

	it('refuses a voice together with samples', () => {
		expect(speechReferencesError(seedAudio, { voice: 'v1', references: [sample()] }, seedAudio.id)).toEqual({
			message: "'Voice' is not used with 'Input References'",
			description: "Clear 'Voice': the voice comes from the samples.",
		});
	});

	it('asks for a voice on a model with a voice list and no samples', () => {
		expect(speechReferencesError(plain, {}, plain.id)?.message).toBe("'Voice' is required for microsoft/mai-voice-2-flash");
		expect(speechReferencesError(fish, {}, fish.id)).toBeUndefined();
	});

	it('checks the sample count against voice_reference.max', () => {
		expect(speechReferencesError(fish, { references: [sample(), sample()] }, fish.id)).toEqual({
			message: "fish-audio/s1 takes up to 1 voice sample in 'Input References', got 2",
			description: 'Remove 1 sample.',
		});
		expect(speechReferencesError(plain, { references: [sample()] }, plain.id)?.message).toBe(
			"microsoft/mai-voice-2-flash does not take voice samples in 'Input References'",
		);
	});

	it('refuses video and images on models without those modes', () => {
		expect(speechReferencesError(fish, { references: [{ kind: 'video', url: 'https://x/c.mp4' }] }, fish.id)?.message).toBe(
			'fish-audio/s1 does not make sound for a video',
		);
		expect(speechReferencesError(fish, { references: [{ kind: 'image', url: 'https://x/i.png' }] }, fish.id)?.message).toBe(
			"fish-audio/s1 does not take an image in 'Input References'",
		);
	});

	it('needs exactly one WAV or MP3 sample to separate tracks, on a model that splits', () => {
		expect(speechReferencesError(seedAudio, { separateTracks: true }, seedAudio.id)?.message).toBe(
			"'Separate Tracks' needs exactly one voice sample in 'Input References'",
		);
		expect(
			speechReferencesError(seedAudio, { separateTracks: true, references: [sample('data:audio/ogg;base64,T2dn', 'ogg')] }, seedAudio.id)
				?.message,
		).toBe("'Separate Tracks' takes a WAV or MP3 recording, got ogg");
		expect(speechReferencesError(fish, { separateTracks: true, references: [sample()] }, fish.id)?.message).toBe(
			"'Separate Tracks' is not available for fish-audio/s1",
		);
	});

	it('applies API limits even without a catalog row', () => {
		const nine = Array.from({ length: 9 }, () => sample());
		expect(speechReferencesError(undefined, { references: nine }, 'm')?.message).toBe(
			"'Input References' has 9 items, the limit is 8",
		);
		expect(speechReferencesError(undefined, { references: [{ kind: 'video', url: 'http://x/c.mp4' }] }, 'm')).toEqual({
			message: "'Input References' item 1: the URL must start with https://",
			description: 'A video goes only as a public https:// link.',
		});
		expect(
			speechReferencesError(undefined, { references: [sample(), { kind: 'image', url: 'https://x/i.png' }] }, 'm')?.message,
		).toBe("'Input References': an image does not go with voice samples");
	});
});

describe('trackFieldNames', () => {
	it('names fields by track type and numbers repeats', () => {
		expect(trackFieldNames('data', [{ type: 'speaker' }, { type: 'sfx' }, { type: 'speaker' }, {}])).toEqual([
			'data_speaker',
			'data_sfx',
			'data_speaker_2',
			'data_track4',
		]);
	});
});

describe('speech capability labels', () => {
	it('shows samples, video and track separation', () => {
		expect(capabilityLabel(seedAudio)).toBe('voice samples up to 3 · voices video · splits tracks');
		expect(capabilityLabel(fish)).toBe('voice samples up to 1');
	});
});

describe('Separate Tracks and WAV', () => {
	it('refuses WAV tracks, which the API does not return', () => {
		expect(speechReferencesError(seedAudio, { references: [sample()], separateTracks: true, responseFormat: 'wav' }, seedAudio.id)).toEqual({
			message: "'Separate Tracks' returns MP3 or PCM tracks, not WAV",
			description: "Set 'Response Format' to MP3 or PCM.",
		});
	});
});

describe('speechReferencesError size limits', () => {
	it('refuses links over 2048 characters and samples over 35 MB together', () => {
		const longUrl = `https://example.com/${'a'.repeat(2050)}.wav`;
		expect(speechReferencesError(undefined, { references: [{ kind: 'audio', url: longUrl }] }, 'm')?.message).toBe(
			"'Input References' item 1: the URL is longer than 2048 characters",
		);
		const big = `data:audio/wav;base64,${'A'.repeat(18 * 1024 * 1024)}`;
		expect(speechReferencesError(undefined, { references: [sample(big), sample(big)] }, 'm')?.message).toBe(
			"'Input References' files are over 35 MB together in base64",
		);
	});
});
