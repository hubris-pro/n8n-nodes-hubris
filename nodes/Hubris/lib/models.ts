import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeListSearchItems,
	INodeListSearchResult,
	INodePropertyOptions,
} from 'n8n-workflow';
import { hubrisRequest } from './api';
import type { HubrisContext } from './api';

export interface Range {
	min: number;
	max: number;
}

export interface ImageCapabilities {
	endpoint?: string;
	input_references?: Range & { min_edge?: number; max_pixels?: number };
	input_role?: string | null;
	region_edit?: 'mask' | 'markup' | null;
	background?: string[];
	output_format?: string[];
	n?: Range;
}

export interface VideoCapabilities {
	input_references?: string[];
	frame_images?: string[];
	/** A list in GET /models, a single value in GET /videos/models. */
	required_input?: string[] | string | null;
	upscale_factor?: Range | null;
	creativity?: Range | null;
}

export interface SpeechCapabilities {
	response_formats?: string[];
	speed?: Range | null;
	instructions?: boolean;
	voice_reference?: { max: number } | null;
}

export interface TranscriptionCapabilities {
	response_formats?: string[];
	timestamp_granularities?: string[];
	diarize?: boolean;
	keyterms_max?: number | null;
}

export interface EmbeddingCapabilities {
	inputs?: string[];
	max_input_tokens?: number;
	encoding_formats?: string[];
}

export interface RerankCapabilities {
	inputs?: string[];
	max_documents?: number;
	top_n?: boolean;
}

export interface CatalogModel {
	id: string;
	display_name?: string;
	input_modalities?: string[];
	output_modalities?: string[];
	supported_voices?: unknown;
	image_capabilities?: ImageCapabilities;
	video_capabilities?: VideoCapabilities;
	speech_capabilities?: SpeechCapabilities;
	transcription_capabilities?: TranscriptionCapabilities;
	rerank_capabilities?: RerankCapabilities;
	embedding_capabilities?: EmbeddingCapabilities;
	pricing?: {
		unit?: string;
		input_rub_per_million?: number;
		output_rub_per_million?: number;
		per_unit?: Array<{ sku?: string; price_rub?: number; unit?: string }>;
	};
}

/** Modalities of the operation model lists, as accepted by GET /models?output_modalities=. */
export type Modality =
	| 'text'
	| 'image'
	| 'video'
	| 'speech'
	| 'transcription'
	| 'embeddings'
	| 'rerank'
	| 'decisions';

/**
 * One catalog request per modality per context: every item of an execution and
 * every keystroke of a list search reuse it.
 */
const catalogCache = new WeakMap<object, Map<string, Promise<unknown>>>();

export async function fetchCatalog(ctx: HubrisContext, modality: Modality): Promise<CatalogModel[]> {
	let byModality = catalogCache.get(ctx);
	if (!byModality) {
		byModality = new Map();
		catalogCache.set(ctx, byModality);
	}
	let pending = byModality.get(modality) as Promise<CatalogModel[]> | undefined;
	if (!pending) {
		pending = hubrisRequest<{ data: CatalogModel[] }>(ctx, {
			method: 'GET',
			path: '/models',
			qs: { output_modalities: modality },
		}).then((body) => body.data ?? []);
		byModality.set(modality, pending);
		pending.catch(() => byModality?.delete(modality));
	}
	return pending;
}

/** A row of GET /videos/models: what POST /videos takes in `provider.options`. */
export interface VideoModel {
	id: string;
	allowed_passthrough_parameters?: string[];
}

/** GET /videos/models, once per context. Needs the API key, unlike GET /models. */
export async function fetchVideoModels(ctx: HubrisContext): Promise<VideoModel[]> {
	let cached = catalogCache.get(ctx);
	if (!cached) {
		cached = new Map();
		catalogCache.set(ctx, cached);
	}
	const key = 'videos/models';
	let pending = cached.get(key) as Promise<VideoModel[]> | undefined;
	if (!pending) {
		pending = hubrisRequest<{ data: VideoModel[] }>(ctx, { method: 'GET', path: '/videos/models' }).then(
			(body) => body.data ?? [],
		);
		cached.set(key, pending);
		pending.catch(() => cached?.delete(key));
	}
	return pending;
}

/** Catalog row of a model, or undefined when the ID is not in the list (then checks are skipped). */
export async function findCatalogModel(
	ctx: HubrisContext,
	modality: Modality,
	modelId: string,
): Promise<CatalogModel | undefined> {
	const models = await fetchCatalog(ctx, modality);
	return models.find((m) => m.id === modelId);
}

function priceLabel(model: CatalogModel): string | undefined {
	const p = model.pricing;
	if (!p) return undefined;
	if (p.unit === 'token') {
		if (!p.input_rub_per_million && !p.output_rub_per_million) return 'free';
		return `${p.input_rub_per_million} ₽/M in · ${p.output_rub_per_million} ₽/M out`;
	}
	const unit = p.per_unit?.find((u) => u.sku === 'output_image') ?? p.per_unit?.[0];
	if (unit && typeof unit.price_rub === 'number') return `from ${unit.price_rub} ₽/${unit.unit}`;
	return undefined;
}

/**
 * Whether the model has a price line for a special mode, such as "Audio Output (video reference)"
 * or "Audio Output (track separation)": the API runs a mode only when it is priced.
 */
export function hasPriceLine(model: CatalogModel, mode: string): boolean {
	const line = `audio output (${mode})`;
	return (model.pricing?.per_unit ?? []).some(
		(u) => (u.sku ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === line,
	);
}

/** A video model's required inputs as a list, whichever catalog the row came from. */
export function requiredVideoInputs(caps: VideoCapabilities | undefined): string[] {
	const raw = caps?.required_input;
	if (!raw) return [];
	return (Array.isArray(raw) ? raw : [raw]).filter((t) => t === 'image' || t === 'video');
}

/** Short capability notes shown next to the price in the model list. */
export function capabilityLabel(model: CatalogModel): string | undefined {
	const notes: string[] = [];
	const img = model.image_capabilities;
	if (img) {
		const refs = img.input_references;
		if (refs && refs.max > 0) {
			const count = refs.min === refs.max ? `${refs.max}` : `up to ${refs.max}`;
			notes.push(
				refs.min > 0 ? `needs ${count} input image${refs.max > 1 ? 's' : ''}` : `edits ${count} images`,
			);
		}
		if (img.region_edit) notes.push(`region edit: ${img.region_edit}`);
		if (img.background?.includes('transparent')) notes.push('transparent background');
		if (img.endpoint === '/v1/chat/completions') notes.push('draws in chat');
	}
	const vid = model.video_capabilities;
	if (vid) {
		for (const t of requiredVideoInputs(vid)) notes.push(`needs a source ${t}`);
		if (vid.upscale_factor) notes.push(`upscale ×${vid.upscale_factor.min}–${vid.upscale_factor.max}`);
	}
	const speech = model.speech_capabilities;
	if (speech) {
		if (speech.speed) notes.push(`speed ${speech.speed.min}–${speech.speed.max}`);
		if (speech.instructions) notes.push('instructions');
		if (speech.voice_reference?.max) notes.push(`voice samples up to ${speech.voice_reference.max}`);
		if (hasPriceLine(model, 'video reference')) notes.push('voices video');
		if (hasPriceLine(model, 'track separation')) notes.push('splits tracks');
	}
	const stt = model.transcription_capabilities;
	if (stt) {
		if (stt.diarize) notes.push('speaker labels');
		if (stt.keyterms_max) notes.push(`key terms up to ${stt.keyterms_max}`);
		if (stt.timestamp_granularities?.length) notes.push(`timestamps: ${stt.timestamp_granularities.join(', ')}`);
	}
	const takesImages =
		model.rerank_capabilities?.inputs?.includes('image') ||
		model.embedding_capabilities?.inputs?.includes('image');
	if (takesImages) notes.push('text and images');
	const embedInputs = model.embedding_capabilities?.inputs ?? [];
	if (embedInputs.includes('audio')) notes.push('audio');
	if (embedInputs.includes('video')) notes.push('video');
	if (embedInputs.includes('file')) notes.push('documents');
	return notes.length ? notes.join(' · ') : undefined;
}

/**
 * Which catalog rows belong to an operation. A model with `image_capabilities` is
 * served by the Image operation whichever endpoint it uses; other chat models that
 * also output images stay in the text list only.
 */
export function matchesModality(model: CatalogModel, modality: string): boolean {
	const out = model.output_modalities ?? ['text'];
	if (modality === 'text') {
		return out.includes('text') && !out.includes('speech') && !out.includes('embeddings');
	}
	if (modality === 'image') {
		return model.image_capabilities !== undefined || (out.includes('image') && !out.includes('text'));
	}
	return out.includes(modality);
}

export function toModelSearchItems(models: CatalogModel[], filter?: string): INodeListSearchItems[] {
	const needle = filter?.trim().toLowerCase();
	return models
		.filter(
			(m) =>
				!needle ||
				m.id.toLowerCase().includes(needle) ||
				(m.display_name ?? '').toLowerCase().includes(needle),
		)
		.map((m) => {
			const description = [priceLabel(m), capabilityLabel(m)].filter(Boolean).join(' · ');
			return { name: m.display_name || m.id, value: m.id, description: description || undefined };
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** GET /models?output_modalities=<modality>. The text list excludes speech and embedding models. */
export async function searchModels(
	ctx: ILoadOptionsFunctions,
	modality: Modality,
	filter?: string,
): Promise<INodeListSearchResult> {
	const models = (await fetchCatalog(ctx, modality)).filter((m) => matchesModality(m, modality));
	return { results: toModelSearchItems(models, filter) };
}

export function voicesToOptions(voices: unknown): INodePropertyOptions[] {
	if (!Array.isArray(voices)) return [];
	return voices
		.filter((v): v is string => typeof v === 'string' && v.length > 0)
		.map((v) => ({ name: v, value: v }));
}

/** Voices of the speech model currently selected in the node (`supported_voices` from the catalog). */
export async function getVoicesForSelectedModel(
	ctx: ILoadOptionsFunctions,
): Promise<INodePropertyOptions[]> {
	const raw = ctx.getCurrentNodeParameter('model') as string | { value?: string } | undefined;
	const modelId = typeof raw === 'string' ? raw : raw?.value;
	if (!modelId) return [];
	const model = await findCatalogModel(ctx, 'speech', modelId);
	const voices = voicesToOptions(model?.supported_voices);
	if (!model?.speech_capabilities?.voice_reference?.max) return voices;
	return [{ name: 'None (Use Input References)', value: '' }, ...voices];
}

export function getModelId(ctx: IExecuteFunctions, itemIndex: number): string {
	const value = ctx.getNodeParameter('model', itemIndex, undefined, { extractValue: true }) as
		| string
		| IDataObject;
	return String(value);
}
