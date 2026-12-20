import { describe, expect, it } from 'vitest';
import {
	buildSpeechBody,
	buildTranscriptionBody,
	defaultSpeechFormat,
	parseKeyterms,
	speechCapsError,
	transcriptionCapsError,
} from '../nodes/Hubris/operations/audio';

describe('buildTranscriptionBody', () => {
	it('sends diarize and keyterms with base64 audio in JSON', () => {
		expect(
			buildTranscriptionBody({
				model: 'microsoft/mai-transcribe-2.5',
				data: 'SUQz',
				format: 'mp3',
				responseFormat: 'verbose_json',
				diarize: true,
				keyterms: ['Hubris'],
			}),
		).toEqual({
			model: 'microsoft/mai-transcribe-2.5',
			input_audio: { data: 'SUQz', format: 'mp3' },
			response_format: 'verbose_json',
			diarize: true,
			keyterms: ['Hubris'],
		});
	});

	it('leaves unset options out', () => {
		expect(buildTranscriptionBody({ model: 'openai/whisper-1', data: 'AA', format: 'wav' })).toEqual({
			model: 'openai/whisper-1',
			input_audio: { data: 'AA', format: 'wav' },
		});
	});
});

describe('parseKeyterms', () => {
	it('splits by commas and new lines', () => {
		expect(parseKeyterms('Hubris, n8n\nWildberries ,')).toEqual(['Hubris', 'n8n', 'Wildberries']);
	});

	it('reads a JSON array', () => {
		expect(parseKeyterms('["a, b", "c"]')).toEqual(['a, b', 'c']);
	});

	it('returns an empty list for nothing', () => {
		expect(parseKeyterms('')).toEqual([]);
		expect(parseKeyterms(undefined)).toEqual([]);
	});
});

describe('transcriptionCapsError', () => {
	const caps = { diarize: false, keyterms_max: 100, response_formats: ['json', 'verbose_json'] };

	it('refuses speaker labels on a model without them', () => {
		expect(transcriptionCapsError(caps, { diarize: true }, 'm')).toEqual({
			message: "'Identify Speakers' is not available for m",
			description:
				"Turn 'Identify Speakers' off, or pick a model marked 'speaker labels' in the 'Model' list.",
		});
	});

	it('refuses more key terms than the model takes', () => {
		const keyterms = Array.from({ length: 101 }, (_, i) => `t${i}`);
		expect(transcriptionCapsError(caps, { keyterms }, 'm')?.message).toBe("'Key Terms' has 101 terms, m takes up to 100");
	});

	it('caps key terms at 1000 even without a catalog row', () => {
		const keyterms = Array.from({ length: 1001 }, (_, i) => `t${i}`);
		expect(transcriptionCapsError(undefined, { keyterms }, 'm')?.message).toMatch(/the limit is 1000/);
	});

	it('passes a request the model can do', () => {
		expect(
			transcriptionCapsError({ diarize: true, keyterms_max: 1000 }, { diarize: true, keyterms: ['a'] }, 'm'),
		).toBeUndefined();
	});
});

describe('speech', () => {
	it('sends instructions and a non-default speed', () => {
		expect(
			buildSpeechBody({
				model: 'bytedance-seed/seed-tts-3-0',
				input: 'Hi',
				voice: 'v',
				responseFormat: 'mp3',
				speed: 1.1,
				instructions: '  Calm and warm ',
			}),
		).toEqual({
			model: 'bytedance-seed/seed-tts-3-0',
			input: 'Hi',
			voice: 'v',
			response_format: 'mp3',
			speed: 1.1,
			instructions: 'Calm and warm',
		});
	});

	it('checks speed range and instructions against the model', () => {
		const caps = { speed: { min: 0.7, max: 1.2 }, instructions: false, response_formats: ['mp3', 'pcm'] };
		expect(speechCapsError(caps, { speed: 1.5, responseFormat: 'mp3' }, 'm')).toEqual({
			message: "'Speed' 1.5 is out of range for m",
			description: 'Use a value from 0.7 to 1.2.',
		});
		expect(speechCapsError(caps, { instructions: 'calm', responseFormat: 'mp3' }, 'm')?.message).toBe(
			"'Instructions' is not available for m",
		);
		expect(speechCapsError({ response_formats: ['mp3'] }, { responseFormat: 'pcm' }, 'm')?.description).toBe(
			'Choose one of: mp3.',
		);
		expect(speechCapsError({ speed: null }, { speed: 1.2, responseFormat: 'mp3' }, 'm')?.message).toBe(
			"'Speed' is not available for m",
		);
		expect(speechCapsError(caps, { speed: 1, responseFormat: 'mp3' }, 'm')).toBeUndefined();
	});

	it('picks MP3 when the model has it, else WAV, else PCM', () => {
		expect(defaultSpeechFormat(undefined)).toBe('mp3');
		expect(defaultSpeechFormat({ response_formats: ['mp3', 'pcm', 'wav'] })).toBe('mp3');
		expect(defaultSpeechFormat({ response_formats: ['pcm', 'wav'] })).toBe('wav');
		expect(defaultSpeechFormat({ response_formats: ['pcm'] })).toBe('pcm');
	});

	it('takes WAV on models that list it and refuses formats the API does not know', () => {
		const all = { response_formats: ['mp3', 'pcm', 'wav'] };
		expect(speechCapsError(all, { responseFormat: 'wav' }, 'google/gemini-2.5-flash-tts')).toBeUndefined();
		expect(speechCapsError({ response_formats: ['mp3', 'pcm'] }, { responseFormat: 'wav' }, 'm')).toEqual({
			message: "'Response Format' wav is not available for m",
			description: 'Choose one of: mp3, pcm.',
		});
		expect(speechCapsError(undefined, { responseFormat: 'ogg' }, 'm')?.description).toBe('Choose one of: mp3, pcm, wav.');
	});
});

describe('timestamp granularities', () => {
	it('sends timestamp_granularities in the JSON body', () => {
		expect(
			buildTranscriptionBody({
				model: 'openai/whisper-1',
				data: 'AA',
				format: 'mp3',
				responseFormat: 'verbose_json',
				timestampGranularities: ['segment', 'word'],
			}),
		).toEqual({
			model: 'openai/whisper-1',
			input_audio: { data: 'AA', format: 'mp3' },
			response_format: 'verbose_json',
			timestamp_granularities: ['segment', 'word'],
		});
	});

	it('needs Verbose JSON and a model that lists the granularity', () => {
		const whisper = { timestamp_granularities: ['word', 'segment'], response_formats: ['json', 'verbose_json'] };
		expect(transcriptionCapsError(whisper, { timestampGranularities: ['word'], responseFormat: 'json' }, 'm')).toEqual({
			message: "'Timestamp Granularities' needs 'Response Format' set to Verbose JSON",
			description: "Set 'Response Format' to Verbose JSON: timestamps come only in that format.",
		});
		expect(
			transcriptionCapsError({ timestamp_granularities: [] }, { timestampGranularities: ['word'], responseFormat: 'verbose_json' }, 'google/chirp-3'),
		).toEqual({
			message: "'Timestamp Granularities' word is not available for google/chirp-3",
			description: "Clear 'Timestamp Granularities', or pick a model marked 'timestamps' in the 'Model' list.",
		});
		expect(
			transcriptionCapsError(whisper, { timestampGranularities: ['segment', 'word'], responseFormat: 'verbose_json' }, 'm'),
		).toBeUndefined();
	});
});
