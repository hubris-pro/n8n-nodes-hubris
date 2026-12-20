import { describe, expect, it } from 'vitest';
import { chatAudioFormatFromBinary } from '../nodes/Hubris/lib/binary';
import { attachmentPart, audioFormatError, buildChatMessages } from '../nodes/Hubris/operations/text';

describe('attachmentPart', () => {
	it('builds a file part with a PDF data URL', () => {
		expect(
			attachmentPart({
				type: 'file',
				url: 'data:application/pdf;base64,JVBE',
				fileName: 'card.pdf',
			}),
		).toEqual({
			type: 'file',
			file: { filename: 'card.pdf', file_data: 'data:application/pdf;base64,JVBE' },
		});
	});

	it('omits the file name when there is none', () => {
		expect(attachmentPart({ type: 'file', url: 'https://example.com/a.pdf' })).toEqual({
			type: 'file',
			file: { file_data: 'https://example.com/a.pdf' },
		});
	});

	it('builds a YouTube video part with processing', () => {
		expect(
			attachmentPart({ type: 'video', url: 'https://youtu.be/ITL6WqcV6sE', processing: 'agentic' }),
		).toEqual({
			type: 'video_url',
			video_url: { url: 'https://youtu.be/ITL6WqcV6sE', processing: 'agentic' },
		});
	});

	it('leaves processing out when the model should decide', () => {
		expect(
			attachmentPart({ type: 'video', url: 'https://youtu.be/x', processing: 'default' }),
		).toEqual({ type: 'video_url', video_url: { url: 'https://youtu.be/x' } });
	});

	it('builds an input_audio part with bare base64', () => {
		expect(attachmentPart({ type: 'audio', base64: 'UklGRg==', format: 'wav' })).toEqual({
			type: 'input_audio',
			input_audio: { data: 'UklGRg==', format: 'wav' },
		});
	});

	it('builds an image part with detail', () => {
		expect(attachmentPart({ type: 'image', url: 'data:image/png;base64,AA==', detail: 'low' })).toEqual({
			type: 'image_url',
			image_url: { url: 'data:image/png;base64,AA==', detail: 'low' },
		});
	});
});

describe('buildChatMessages with attachments', () => {
	it('puts each attachment as a separate part after the prompt text', () => {
		const parts = [
			attachmentPart({ type: 'file', url: 'data:application/pdf;base64,JVBE', fileName: 'a.pdf' }),
			attachmentPart({ type: 'video', url: 'https://youtu.be/x' }),
		];
		expect(buildChatMessages({ prompt: 'Summarize', parts })).toEqual([
			{ role: 'user', content: [{ type: 'text', text: 'Summarize' }, ...parts] },
		]);
	});
});

describe('audio formats for chat', () => {
	it('takes the format from the extension', () => {
		expect(chatAudioFormatFromBinary({ fileName: 'voice.MP3' })).toBe('mp3');
		expect(chatAudioFormatFromBinary({ fileName: 'a.aif' })).toBe('aiff');
		expect(chatAudioFormatFromBinary({ fileName: 'note.opus' })).toBe('ogg');
	});

	it('falls back to the MIME type, but never to webm', () => {
		expect(chatAudioFormatFromBinary({ mimeType: 'audio/x-wav' })).toBe('wav');
		expect(chatAudioFormatFromBinary({ fileName: 'a.webm', mimeType: 'audio/webm' })).toBeUndefined();
	});

	it('rejects flac and aac for OpenAI models only', () => {
		expect(audioFormatError('openai/gpt-audio', 'flac')).toEqual({
			message: "openai/gpt-audio does not take flac recordings in 'Attachments'",
			description: 'Convert the recording to wav or mp3, or pick a model of another vendor.',
		});
		expect(audioFormatError('openai/gpt-audio', 'aac')?.message).toMatch(/aac/);
		expect(audioFormatError('openai/gpt-audio', 'wav')).toBeUndefined();
		expect(audioFormatError('google/gemini-3.8-flash', 'flac')).toBeUndefined();
	});
});
