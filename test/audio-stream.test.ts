import { describe, expect, it } from 'vitest';
import { wavFromPcm16 } from '../nodes/Hubris/lib/binary';
import { collectAudioStream } from '../nodes/Hubris/operations/text';

const chunk = (delta: object, extra: object = {}) =>
	`data: ${JSON.stringify({ id: 'chatcmpl-1', model: 'openai/gpt-audio', choices: [{ index: 0, delta }], ...extra })}`;

describe('collectAudioStream', () => {
	it('joins audio, transcript, text and usage across chunks', () => {
		const a = Buffer.from([1, 2, 3, 4, 5, 6]).toString('base64');
		const b = Buffer.from([7, 8, 9]).toString('base64');
		const sse = [
			chunk({ role: 'assistant' }),
			chunk({ audio: { id: 'audio_1', data: a, transcript: 'Hel' } }),
			chunk({ audio: { id: 'audio_1', data: b, transcript: 'lo' } }),
			`data: ${JSON.stringify({ id: 'chatcmpl-1', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}`,
			`data: ${JSON.stringify({ id: 'chatcmpl-1', choices: [], usage: { prompt_tokens: 5, cost: 12 } })}`,
			'data: [DONE]',
			'',
		].join('\n\n');
		const r = collectAudioStream(sse);
		expect([...r.audio]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
		expect(r.transcript).toBe('Hello');
		expect(r.finish_reason).toBe('stop');
		expect(r.usage).toEqual({ prompt_tokens: 5, cost: 12 });
		expect(r.model).toBe('openai/gpt-audio');
		expect(r.error).toBeUndefined();
	});

	it('decodes unpadded chunks by joining them first', () => {
		const whole = Buffer.from('abcdefgh').toString('base64');
		const sse = [chunk({ audio: { data: whole.slice(0, 5) } }), chunk({ audio: { data: whole.slice(5) } })].join('\n');
		expect(collectAudioStream(sse).audio.toString()).toBe('abcdefgh');
	});

	it('keeps text content and ignores comments and broken lines', () => {
		const sse = [': ping', chunk({ content: 'Hi ' }), 'data: {broken', chunk({ content: 'there' })].join('\n');
		expect(collectAudioStream(sse).text).toBe('Hi there');
	});

	it('reports an error event from the stream', () => {
		const sse = `data: ${JSON.stringify({ error: { message: 'Upstream failed' } })}\n`;
		expect(collectAudioStream(sse).error).toBe('Upstream failed');
	});
});

describe('wavFromPcm16', () => {
	it('writes a 44-byte header for 24 kHz mono 16-bit audio', () => {
		const wav = wavFromPcm16(Buffer.from([0, 0, 1, 0]));
		expect(wav.length).toBe(48);
		expect(wav.toString('latin1', 0, 4)).toBe('RIFF');
		expect(wav.toString('latin1', 8, 12)).toBe('WAVE');
		expect(wav.readUInt32LE(24)).toBe(24000);
		expect(wav.readUInt16LE(34)).toBe(16);
		expect(wav.readUInt32LE(40)).toBe(4);
	});
});
