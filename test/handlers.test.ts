import { describe, expect, it } from 'vitest';
import { speech } from '../nodes/Hubris/operations/audio';
import { embed } from '../nodes/Hubris/operations/embeddings';
import { generate as generateImage } from '../nodes/Hubris/operations/image';
import { generate as generateVideo, idempotencyKeyError, idempotencyKeyOf } from '../nodes/Hubris/operations/video';
import { transcribe } from '../nodes/Hubris/operations/youtube';
import { getVoicesForSelectedModel } from '../nodes/Hubris/lib/models';
import type { ILoadOptionsFunctions } from 'n8n-workflow';
import { fakeCtx, path } from './fake-ctx';
import type { SentRequest } from './fake-ctx';

const seedAudio = {
	id: 'bytedance-seed/seed-audio-1-5',
	input_modalities: ['text', 'image', 'audio', 'video'],
	supported_voices: ['v1', 'v2'],
	speech_capabilities: { response_formats: ['mp3', 'pcm'], voice_reference: { max: 3 } },
	pricing: { per_unit: [{ sku: 'Audio Output (track separation)', price_rub: 6.32, unit: 'minute' }] },
};

describe('Generate Speech with Separate Tracks', () => {
	const tracks = [
		{ type: 'speaker', description: 'Voice', audio: Buffer.from('ID3speech').toString('base64'), media_type: 'audio/mpeg' },
		{ type: 'bgm', description: 'Music', audio: Buffer.from('raw').toString('base64'), media_type: 'audio/pcm;rate=24000;channels=1' },
	];
	const route = (req: SentRequest) => {
		if (path(req) === '/models') return { body: { data: [seedAudio] } };
		if (path(req) === '/audio/speech') return { body: { tracks } };
		return undefined;
	};

	it('sends one sample with separate_tracks and returns each track in its own binary field', async () => {
		const { ctx, sent } = fakeCtx(
			{
				model: { value: seedAudio.id },
				input: 'split',
				voice: '',
				inputReferences: { items: [{ kind: 'audio', source: 'binary', binaryPropertyName: 'rec' }] },
				options: { separateTracks: true, binaryPropertyName: 'track' },
			},
			route,
			{ rec: { data: Buffer.from('ID3...'), mimeType: 'audio/mpeg', fileName: 'talk.mp3' } },
		);
		const [item] = await speech(ctx, 0);
		const post = sent.find((r) => path(r) === '/audio/speech')!;
		expect(post.body).toEqual({
			model: seedAudio.id,
			input: 'split',
			response_format: 'mp3',
			input_references: [{ type: 'input_audio', input_audio: { data: `data:audio/mpeg;base64,${Buffer.from('ID3...').toString('base64')}` } }],
			separate_tracks: true,
		});
		expect(post.timeout).toBe(600_000);
		expect(Object.keys(item.binary ?? {})).toEqual(['track_speaker', 'track_bgm']);
		expect(item.binary?.track_speaker).toMatchObject({ fileName: 'track_speaker.mp3', mimeType: 'audio/mpeg' });
		expect(item.binary?.track_bgm).toMatchObject({ fileName: 'track_bgm.pcm', mimeType: 'audio/pcm' });
		expect(item.json).toEqual({
			model: seedAudio.id,
			tracks: [
				{ type: 'speaker', description: 'Voice', media_type: 'audio/mpeg', binaryField: 'track_speaker' },
				{ type: 'bgm', description: 'Music', media_type: 'audio/pcm;rate=24000;channels=1', binaryField: 'track_bgm' },
			],
		});
		expect(JSON.stringify(item.json)).not.toContain(tracks[0].audio);
	});

	it('offers None as a voice on models that take samples', async () => {
		const { ctx } = fakeCtx({ model: { value: seedAudio.id } }, route);
		const options = await getVoicesForSelectedModel(ctx as unknown as ILoadOptionsFunctions);
		expect(options[0]).toEqual({ name: 'None (Use Input References)', value: '' });
		expect(options.slice(1).map((o) => o.value)).toEqual(['v1', 'v2']);
	});
});

describe('Idempotency Key from an expression', () => {
	it('takes numbers as text and refuses characters a header cannot carry', () => {
		expect(idempotencyKeyOf(1234)).toBe('1234');
		expect(idempotencyKeyOf(undefined)).toBe('');
		expect(idempotencyKeyError('заказ-1')?.message).toBe("'Idempotency Key' has characters an HTTP header cannot carry");
		expect(idempotencyKeyError('a\nb')?.message).toBe("'Idempotency Key' has characters an HTTP header cannot carry");
		expect(idempotencyKeyError('order-1234')).toBeUndefined();
	});

	it('sends a numeric key as the Idempotency-Key header', async () => {
		const { ctx, sent } = fakeCtx(
			{ model: { value: 'google/veo-3.1-lite' }, prompt: 'Sea', options: { idempotencyKey: 1234 } },
			(req) => (path(req) === '/models' ? { body: { data: [] } } : { statusCode: 202, body: { id: 'v', status: 'pending' } }),
		);
		await generateVideo(ctx, 0);
		expect(sent.find((r) => path(r) === '/videos')?.headers?.['Idempotency-Key']).toBe('1234');
	});
});

describe('YouTube → Transcribe request', () => {
	it('posts to /video/transcriptions, waits up to 15 minutes and adds cost_rub', async () => {
		const { ctx, sent } = fakeCtx({ url: 'youtu.be/ITL6WqcV6sE', mode: 'exact', diarize: true }, () => ({
			body: { text: 'hi', video: { id: 'ITL6WqcV6sE' }, usage: { cost: 1840 } },
		}));
		const [item] = await transcribe(ctx, 0);
		expect(sent).toHaveLength(1);
		expect(path(sent[0])).toBe('/video/transcriptions');
		expect(sent[0].body).toEqual({ url: 'youtu.be/ITL6WqcV6sE', mode: 'exact', diarize: true });
		expect(sent[0].timeout).toBe(900_000);
		expect(item.json.cost_rub).toBe(18.4);
	});
});

describe('Embed request', () => {
	it('reads the catalog only when there are images, and sends one multimodal item', async () => {
		const route = (req: SentRequest) =>
			path(req) === '/models'
				? { body: { data: [{ id: 'cohere/embed-v4', embedding_capabilities: { inputs: ['image', 'text'] } }] } }
				: { body: { model: 'cohere/embed-v4', data: [{ index: 0, embedding: [0.1] }], usage: {} } };
		const plain = fakeCtx({ model: { value: 'cohere/embed-v4' }, input: 'hi', options: {} }, route);
		await embed(plain.ctx, 0);
		expect(plain.sent.map(path)).toEqual(['/embeddings']);

		const withImage = fakeCtx(
			{ model: { value: 'cohere/embed-v4' }, input: 'red shoe', inputImages: { items: [{ source: 'url', url: 'https://example.com/a.jpg' }] }, options: {} },
			route,
		);
		await embed(withImage.ctx, 0);
		expect(withImage.sent.map(path)).toEqual(['/models', '/embeddings']);
		expect(withImage.sent[1].body?.input).toEqual([
			{ content: [{ type: 'text', text: 'red shoe' }, { type: 'image_url', image_url: { url: 'https://example.com/a.jpg' } }] },
		]);
	});
});

describe('Image request with mask and provider options', () => {
	it('sends both in one black-forest-labs object', async () => {
		const flux = { id: 'black-forest-labs/flux-3-1-image', image_capabilities: { endpoint: '/v1/images/generations', input_references: { min: 0, max: 4 }, region_edit: 'mask' } };
		const { ctx, sent } = fakeCtx(
			{
				model: { value: flux.id },
				prompt: 'blue hat',
				inputImages: { items: [{ source: 'url', url: 'https://example.com/cat.jpg' }] },
				options: { maskBinaryProperty: 'mask', providerOptions: '{"safety_tolerance": 4}' },
			},
			(req) =>
				path(req) === '/models'
					? { body: { data: [flux] } }
					: { body: { data: [{ b64_json: Buffer.from('png').toString('base64'), media_type: 'image/png' }] } },
			{ mask: { data: Buffer.from('m'), mimeType: 'image/png' } },
		);
		await generateImage(ctx, 0);
		expect(sent.find((r) => path(r) === '/images/generations')?.body?.provider).toEqual({
			options: { 'black-forest-labs': { safety_tolerance: 4, mask: `data:image/png;base64,${Buffer.from('m').toString('base64')}` } },
		});
	});
});
