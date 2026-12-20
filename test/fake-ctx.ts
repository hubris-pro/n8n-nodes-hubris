import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';

export interface SentRequest {
	method: string;
	url: string;
	body?: IDataObject;
	qs?: IDataObject;
	headers?: Record<string, string>;
	timeout?: number;
}

type Route = (req: SentRequest) => { statusCode?: number; body: unknown; headers?: Record<string, string> } | undefined;

/**
 * A minimal IExecuteFunctions for one item: node parameters by name (dotted paths
 * such as 'inputReferences.items' included), binary fields, and a router that
 * answers Hubris API calls and records every request the node sends.
 */
export function fakeCtx(
	params: IDataObject,
	route: Route,
	binary: Record<string, { data: Buffer; mimeType: string; fileName?: string }> = {},
) {
	const sent: SentRequest[] = [];
	const ctx = {
		getNode: () => ({ name: 'Hubris', type: 'hubris', typeVersion: 1, position: [0, 0], parameters: {} }),
		getCredentials: async () => ({ apiKey: 'sk-gw-test', baseUrl: 'https://api.hubris.pro/v1' }),
		getNodeParameter: (name: string, _i: number, fallback?: unknown, opts?: { extractValue?: boolean }) => {
			const value = name.split('.').reduce<unknown>((o, k) => (o as IDataObject | undefined)?.[k], params);
			if (value === undefined) return fallback;
			if (opts?.extractValue && typeof value === 'object' && value !== null) return (value as IDataObject).value;
			return value;
		},
		continueOnFail: () => false,
		getTimezone: () => (params.__timezone as string | undefined) ?? 'UTC',
		getCurrentNodeParameter: (name: string) => params[name],
		helpers: {
			assertBinaryData: (_i: number, field: string) => {
				const b = binary[field];
				if (!b) throw new Error(`no binary field ${field}`);
				return { mimeType: b.mimeType, fileName: b.fileName, data: '' };
			},
			getBinaryDataBuffer: async (_i: number, field: string) => binary[field].data,
			prepareBinaryData: async (data: Buffer, fileName: string, mimeType: string) => ({
				data: data.toString('base64'),
				fileName,
				mimeType,
			}),
			httpRequestWithAuthentication: async (_cred: string, options: IDataObject) => {
				const req: SentRequest = {
					method: options.method as string,
					url: options.url as string,
					body: options.body as IDataObject | undefined,
					qs: options.qs as IDataObject | undefined,
					headers: options.headers as Record<string, string> | undefined,
					timeout: options.timeout as number | undefined,
				};
				sent.push(req);
				const res = route(req);
				if (!res) return { statusCode: 404, body: { error: { message: `no route for ${req.method} ${req.url}` } }, headers: {} };
				return { statusCode: res.statusCode ?? 200, body: res.body, headers: res.headers ?? {} };
			},
		},
	};
	return { ctx: ctx as unknown as IExecuteFunctions, sent };
}

export const path = (req: SentRequest) => req.url.replace('https://api.hubris.pro/v1', '');
