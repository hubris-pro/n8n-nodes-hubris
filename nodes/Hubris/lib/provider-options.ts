import type { IDataObject } from 'n8n-workflow';
import type { Issue } from './issue';

/** Vendor slug of a model ID, the key of `provider.options`: 'heygen' for 'heygen/avatar-iv'. */
export const vendorOf = (modelId: string): string => modelId.split('/')[0];

/**
 * The 'Provider Options' JSON field: an object, given as text or already parsed by n8n.
 * Empty text and {} mean no options.
 */
export function parseProviderOptions(raw: unknown): { options?: IDataObject; issue?: Issue } {
	let value: unknown = raw;
	if (typeof raw === 'string') {
		if (!raw.trim()) return {};
		try {
			value = JSON.parse(raw);
		} catch {
			return {
				issue: {
					message: "'Provider Options' is not valid JSON",
					description: 'Enter a JSON object, e.g. {"voice_id": "…"}.',
				},
			};
		}
	}
	if (value === undefined || value === null) return {};
	if (typeof value !== 'object' || Array.isArray(value)) {
		return {
			issue: {
				message: "'Provider Options' must be a JSON object",
				description: 'Enter settings as keys and values, e.g. {"voice_id": "…"}.',
			},
		};
	}
	const options = value as IDataObject;
	return Object.keys(options).length ? { options } : {};
}
