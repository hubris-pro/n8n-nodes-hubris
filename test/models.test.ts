import { describe, expect, it } from 'vitest';
import {
	capabilityLabel,
	matchesModality,
	requiredVideoInputs,
	toModelSearchItems,
	voicesToOptions,
} from '../nodes/Hubris/lib/models';

describe('voicesToOptions', () => {
	it('maps voice ids to options', () => {
		expect(voicesToOptions(['loongjohn', 'longanhuan_v3.6'])).toEqual([
			{ name: 'loongjohn', value: 'loongjohn' },
			{ name: 'longanhuan_v3.6', value: 'longanhuan_v3.6' },
		]);
	});

	it('returns an empty list for models without voices', () => {
		expect(voicesToOptions(undefined)).toEqual([]);
		expect(voicesToOptions([])).toEqual([]);
	});
});

describe('matchesModality', () => {
	it('keeps text models and drops speech and embedding rows from the text list', () => {
		expect(matchesModality({ id: 'a', output_modalities: ['text'] }, 'text')).toBe(true);
		expect(matchesModality({ id: 'b', output_modalities: ['image', 'text'] }, 'text')).toBe(true);
		expect(matchesModality({ id: 'c', output_modalities: ['speech'] }, 'text')).toBe(false);
		expect(matchesModality({ id: 'd', output_modalities: ['embeddings'] }, 'text')).toBe(false);
	});

	it('keeps image-only rows and chat models that declare image capabilities', () => {
		expect(matchesModality({ id: 'a', output_modalities: ['image'] }, 'image')).toBe(true);
		expect(matchesModality({ id: 'b', output_modalities: ['image', 'text'] }, 'image')).toBe(false);
		expect(
			matchesModality(
				{
					id: 'google/gemini-nano-banana-3',
					output_modalities: ['image', 'text'],
					image_capabilities: { endpoint: '/v1/chat/completions' },
				},
				'image',
			),
		).toBe(true);
	});

	it('describes per-unit pricing', () => {
		const items = toModelSearchItems([
			{
				id: 'x/flux',
				display_name: 'Flux',
				output_modalities: ['image'],
				pricing: { unit: 'image', per_unit: [{ sku: 'output_image', price_rub: 3.8, unit: 'megapixel' }] },
			},
		]);
		expect(items[0].description).toBe('from 3.8 ₽/megapixel');
	});
});

const models = [
	{
		id: 'anthropic/claude-sonnet-5',
		display_name: 'Claude Sonnet 5',
		output_modalities: ['text'],
		pricing: { unit: 'token', input_rub_per_million: 273, output_rub_per_million: 1365 },
	},
	{
		id: 'openai/gpt-4o-mini',
		display_name: 'GPT-4o mini',
		output_modalities: ['text'],
		pricing: { unit: 'token', input_rub_per_million: 13.6, output_rub_per_million: 54.7 },
	},
	{
		id: 'microsoft/mai-voice-2-flash',
		display_name: 'MAI Voice 2 Flash',
		output_modalities: ['speech'],
		pricing: { unit: 'character', input_rub_per_million: 0, output_rub_per_million: 0 },
	},
];

describe('toModelSearchItems', () => {
	it('filters by name or id, case-insensitive', () => {
		const items = toModelSearchItems(models, 'GPT');
		expect(items.map((m) => m.value)).toEqual(['openai/gpt-4o-mini']);
	});

	it('describes token pricing in rubles per million', () => {
		const items = toModelSearchItems(models);
		expect(items[0]).toMatchObject({ name: 'Claude Sonnet 5', value: 'anthropic/claude-sonnet-5' });
		expect(items[0].description).toBe('273 ₽/M in · 1365 ₽/M out');
	});

	it('sorts by display name', () => {
		expect(toModelSearchItems(models).map((m) => m.name)).toEqual([
			'Claude Sonnet 5',
			'GPT-4o mini',
			'MAI Voice 2 Flash',
		]);
	});
});

describe('capabilityLabel', () => {
	it('describes image editing, region edit and transparency', () => {
		expect(
			capabilityLabel({
				id: 'x',
				image_capabilities: {
					input_references: { min: 0, max: 10 },
					region_edit: 'mask',
					background: ['auto', 'transparent'],
				},
			}),
		).toBe('edits up to 10 images · region edit: mask · transparent background');
	});

	it('marks edit-only image models', () => {
		expect(
			capabilityLabel({ id: 'x', image_capabilities: { input_references: { min: 1, max: 1 } } }),
		).toBe('needs 1 input image');
	});

	it('marks video models that need a source and upscale', () => {
		expect(
			capabilityLabel({
				id: 'x',
				video_capabilities: { required_input: ['video'], upscale_factor: { min: 1.5, max: 3 } },
			}),
		).toBe('needs a source video · upscale ×1.5–3');
	});

	it('describes speech and transcription limits', () => {
		expect(
			capabilityLabel({
				id: 'x',
				speech_capabilities: { speed: { min: 0.5, max: 2 }, instructions: true },
			}),
		).toBe('speed 0.5–2 · instructions');
		expect(
			capabilityLabel({
				id: 'y',
				transcription_capabilities: { diarize: true, keyterms_max: 1000 },
			}),
		).toBe('speaker labels · key terms up to 1000');
	});

	it('returns undefined when there is nothing to say', () => {
		expect(capabilityLabel({ id: 'x' })).toBeUndefined();
	});
});

describe('requiredVideoInputs', () => {
	it('reads both catalog shapes and drops inputs the API cannot take', () => {
		expect(requiredVideoInputs({ required_input: ['image', 'audio'] })).toEqual(['image']);
		expect(requiredVideoInputs({ required_input: 'video' })).toEqual(['video']);
		expect(requiredVideoInputs({ required_input: null })).toEqual([]);
		expect(requiredVideoInputs(undefined)).toEqual([]);
	});
});
