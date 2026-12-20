import type { INodeProperties } from 'n8n-workflow';
import { binaryPropertyOutput, modelProperty } from './shared';

const show = (operation: string) => ({ show: { resource: ['video'], operation: [operation] } });

export const videoOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['video'] } },
	options: [
		{
			name: 'Generate',
			value: 'generate',
			action: 'Start a video generation job',
			description: 'Start a job and return its ID. Check it later with the Get operation.',
		},
		{
			name: 'Get',
			value: 'get',
			action: 'Get a video job',
			description: 'Check a job by ID and download the result once it is ready',
		},
	],
	default: 'generate',
};

export const videoGenerateFields: INodeProperties[] = [
	modelProperty('searchVideoModels', 'kwaivgi/kling-v3.0-pro', show('generate')),
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		required: true,
		description: 'Description of the video to generate',
		displayOptions: show('generate'),
	},
	{
		displayName: 'Input References',
		name: 'inputReferences',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Reference',
		default: {},
		description:
			'Source video or photos for models that work with existing footage: upscale and edit a video, animate a photo into an avatar. Up to 4 items, one video at most. Models that need a source say so in the list.',
		displayOptions: show('generate'),
		options: [
			{
				name: 'items',
				displayName: 'Reference',
				values: [
					{
						displayName: 'Content',
						name: 'kind',
						type: 'options',
						default: 'image',
						options: [
							{ name: 'Image', value: 'image' },
							{ name: 'Video', value: 'video', description: 'HTTPS link only' },
						],
					},
					{
						displayName: 'Content Source',
						name: 'source',
						type: 'options',
						default: 'url',
						options: [
							{ name: 'Binary Field', value: 'binary' },
							{ name: 'URL', value: 'url' },
						],
						displayOptions: { show: { kind: ['image'] } },
					},
					{
						displayName: 'Input Binary Field',
						name: 'binaryPropertyName',
						type: 'string',
						default: 'data',
						hint: 'PNG or JPEG image, under 10 MB in base64',
						displayOptions: { show: { kind: ['image'], source: ['binary'] } },
					},
					{
						displayName: 'URL',
						name: 'url',
						type: 'string',
						default: '',
						placeholder: 'e.g. https://example.com/source.mp4',
						description:
							'Direct HTTPS link to the file. A video must be mp4, mov or webm, up to 50 MB, served without redirects.',
						displayOptions: { hide: { source: ['binary'] } },
					},
				],
			},
		],
	},
	{
		displayName:
			'Generation takes a few minutes. This operation returns a job ID right away — add a Wait node and the Get operation to fetch the finished video.',
		name: 'asyncNotice',
		type: 'notice',
		default: '',
		displayOptions: show('generate'),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('generate'),
		options: [
			{
				displayName: 'Aspect Ratio',
				name: 'aspect_ratio',
				type: 'string',
				default: '',
				placeholder: 'e.g. 16:9',
				description: 'Aspect ratio supported by the model',
			},
			{
				displayName: 'Creativity',
				name: 'creativity',
				type: 'number',
				default: -1,
				typeOptions: { minValue: -1, maxValue: 1, numberPrecision: 2 },
				description:
					'Upscale models only: from 0 (precise, no invented detail) to 1 (creative). -1 keeps the model default.',
			},
			{
				displayName: 'Duration (Seconds)',
				name: 'duration',
				type: 'number',
				default: 0,
				typeOptions: { minValue: 0, maxValue: 60 },
				description: 'Video length in seconds. 0 keeps the model default.',
			},
			{
				displayName: 'First Frame Binary Field',
				name: 'firstFrameBinary',
				type: 'string',
				default: '',
				description: 'Name of the input binary field with the first-frame image (image-to-video)',
			},
			{
				displayName: 'First Frame URL',
				name: 'firstFrameUrl',
				type: 'string',
				default: '',
				description: 'HTTPS URL of the first-frame image. Ignored when the binary field is set.',
			},
			{
				displayName: 'Generate Audio',
				name: 'generate_audio',
				type: 'boolean',
				default: false,
				description: 'Whether to generate sound (models that support audio only)',
			},
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				placeholder: 'e.g. order-1234-video',
				description:
					'A unique string per video, up to 255 characters. A repeated request with the same key returns the job already started instead of starting and paying for a new one.',
			},
			{
				displayName: 'Last Frame Binary Field',
				name: 'lastFrameBinary',
				type: 'string',
				default: '',
				description: 'Name of the input binary field with the last-frame image',
			},
			{
				displayName: 'Last Frame URL',
				name: 'lastFrameUrl',
				type: 'string',
				default: '',
				description: 'HTTPS URL of the last-frame image. Ignored when the binary field is set.',
			},
			{
				displayName: 'Provider Options',
				name: 'providerOptions',
				type: 'json',
				default: '{}',
				description:
					"Model-specific settings as a JSON object, sent as 'provider.options.&lt;vendor&gt;.parameters'. The keys a model takes are in 'allowed_passthrough_parameters' of GET /videos/models; HeyGen avatars need {\"voice_id\": \"…\"}.",
			},
			{
				displayName: 'Resolution',
				name: 'resolution',
				type: 'string',
				default: '',
				placeholder: 'e.g. 1080p',
				description: 'Resolution supported by the model',
			},
			{
				displayName: 'Seed',
				name: 'seed',
				type: 'number',
				default: 0,
				description: 'Seed for reproducible results (models that support it). 0 means random.',
			},
			{
				displayName: 'Size',
				name: 'size',
				type: 'string',
				default: '',
				placeholder: 'e.g. 1280x720',
				description: 'Exact frame size supported by the model',
			},
			{
				displayName: 'Upscale Factor',
				name: 'upscale_factor',
				type: 'options',
				default: 0,
				options: [
					{ name: 'Model Default', value: 0 },
					{ name: '×1.5', value: 1.5 },
					{ name: '×2', value: 2 },
					{ name: '×2.5', value: 2.5 },
					{ name: '×3', value: 3 },
				],
				description: 'Upscale models only: how many times to enlarge the source video',
			},
		],
	},
];

export const videoGetFields: INodeProperties[] = [
	{
		displayName: 'Video ID',
		name: 'videoId',
		type: 'string',
		default: '',
		required: true,
		description:
			'Job ID returned by the Generate operation. Status is one of pending, in_progress, completed or failed. Videos are stored for 72 hours after creation.',
		displayOptions: show('get'),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('get'),
		options: [
			{
				displayName: 'Download Video',
				name: 'download',
				type: 'boolean',
				default: true,
				description: 'Whether to download the finished video into a binary field',
			},
			binaryPropertyOutput('data'),
		],
	},
];
