import type { INodeProperties } from 'n8n-workflow';
import { binaryPropertyOutput, modelProperty } from './shared';

const show = { show: { resource: ['image'], operation: ['generate'] } };

export const imageOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['image'] } },
	options: [
		{
			name: 'Generate',
			value: 'generate',
			action: 'Generate an image',
			description: 'Create or edit an image from a text prompt and optional input images',
		},
	],
	default: 'generate',
};

export const imageFields: INodeProperties[] = [
	modelProperty('searchImageModels', 'black-forest-labs/flux.2-pro', show),
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		required: true,
		description: 'Description of the image to generate, or what to change in the input images',
		displayOptions: show,
	},
	{
		displayName: 'Input Images',
		name: 'inputImages',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Input Image',
		default: {},
		description:
			'Pictures to edit, combine or use as a style reference. How many a model takes is shown in the model list; models that only edit need at least one.',
		displayOptions: show,
		options: [
			{
				name: 'items',
				displayName: 'Input Image',
				values: [
					{
						displayName: 'Image Source',
						name: 'source',
						type: 'options',
						default: 'binary',
						options: [
							{ name: 'Binary Field', value: 'binary' },
							{ name: 'URL', value: 'url' },
						],
					},
					{
						displayName: 'Input Binary Field',
						name: 'binaryPropertyName',
						type: 'string',
						default: 'data',
						hint: 'The name of the input binary field with the image',
						displayOptions: { show: { source: ['binary'] } },
					},
					{
						displayName: 'URL',
						name: 'url',
						type: 'string',
						default: '',
						placeholder: 'e.g. https://example.com/photo.jpg',
						displayOptions: { show: { source: ['url'] } },
					},
				],
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show,
		options: [
			{
				displayName: 'Aspect Ratio',
				name: 'aspect_ratio',
				type: 'string',
				default: '',
				placeholder: 'e.g. 16:9',
				description: 'Aspect ratio such as 1:1, 16:9 or auto, depending on the model',
			},
			{
				displayName: 'Background',
				name: 'background',
				type: 'options',
				default: '',
				options: [
					{ name: 'Auto', value: 'auto' },
					{ name: 'Model Default', value: '' },
					{ name: 'Opaque', value: 'opaque' },
					{ name: 'Transparent', value: 'transparent' },
				],
				description:
					"Transparent background works with PNG and WebP output, on models marked 'transparent background'",
			},
			{
				displayName: 'Frame Count',
				name: 'frame_count',
				type: 'number',
				default: 0,
				typeOptions: { minValue: 0, maxValue: 64, numberPrecision: 0 },
				description:
					"Number of frames of an animated GIF, from 2 to 64, on models that list GIF. The model draws all frames on one sheet up to 3840 px, so many frames need a smaller 'Size'. Needs 'Output Format' GIF; 0 keeps the model default.",
			},
			{
				displayName: 'Frame Duration (Ms)',
				name: 'frame_duration_ms',
				type: 'number',
				default: 0,
				typeOptions: { minValue: 0, maxValue: 2000, numberPrecision: 0 },
				description:
					"How long each GIF frame is shown, from 20 to 2000 milliseconds. Needs 'Output Format' GIF. 0 keeps the model default.",
			},
			{
				displayName: 'Markup Binary Field',
				name: 'markupBinaryProperty',
				type: 'string',
				default: '',
				description:
					"Region edit by markup (models marked 'region edit: markup'): a transparent PNG of the same size as the first input image with the area to change painted over. Name the markup color in the prompt.",
			},
			{
				displayName: 'Mask Binary Field',
				name: 'maskBinaryProperty',
				type: 'string',
				default: '',
				description:
					"Region edit by mask (models marked 'region edit: mask'): a black image of the same size as the first input image with the area to redraw painted white",
			},
			{
				displayName: 'Number of Images',
				name: 'n',
				type: 'number',
				default: 1,
				typeOptions: { minValue: 1 },
				description: 'How many images to generate (capped by the model limit)',
			},
			{
				displayName: 'Output Compression',
				name: 'output_compression',
				type: 'number',
				default: 100,
				typeOptions: { minValue: 0, maxValue: 100 },
				description: 'Compression from 0 to 100 for JPEG and WebP output. 100 keeps the model default.',
			},
			{
				displayName: 'Output Format',
				name: 'output_format',
				type: 'options',
				default: '',
				options: [
					{ name: 'GIF', value: 'gif' },
					{ name: 'JPEG', value: 'jpeg' },
					{ name: 'Model Default', value: '' },
					{ name: 'PNG', value: 'png' },
					{ name: 'WebP', value: 'webp' },
				],
				description: 'File format of the image, when the model offers a choice',
			},
			{
				displayName: 'Provider Options',
				name: 'providerOptions',
				type: 'json',
				default: '{}',
				description:
					"Model-specific settings as a JSON object, sent as 'provider.options.&lt;vendor&gt;' (the vendor is the model ID before '/'): e.g. {\"moderation\": \"low\"} for GPT Image, {\"safety_tolerance\": 4} for FLUX, 'style' and 'controls' for Recraft. A setting the model does not have is dropped without an error.",
			},
			binaryPropertyOutput('data'),
			{
				displayName: 'Quality',
				name: 'quality',
				type: 'options',
				default: '',
				options: [
					{ name: 'Auto', value: 'auto' },
					{ name: 'Extra High', value: 'xhigh' },
					{ name: 'High', value: 'high' },
					{ name: 'Low', value: 'low' },
					{ name: 'Max', value: 'max' },
					{ name: 'Medium', value: 'medium' },
					{ name: 'Model Default', value: '' },
				],
				description: 'Image quality, when the model supports it',
			},
			{
				displayName: 'Resolution',
				name: 'resolution',
				type: 'string',
				default: '',
				placeholder: 'e.g. 2K',
				description: 'Size tier such as 1K, 2K or 4K, depending on the model',
			},
			{
				displayName: 'Seed',
				name: 'seed',
				type: 'number',
				default: 0,
				description: 'Number for a repeatable result (models that support it). 0 means random.',
			},
			{
				displayName: 'Separate Items',
				name: 'separateItems',
				type: 'boolean',
				default: true,
				description: 'Whether to output each image as a separate item',
			},
			{
				displayName: 'Size',
				name: 'size',
				type: 'string',
				default: '',
				placeholder: 'e.g. 1024x1024',
				description: 'Image size such as 1024x1024, or a tier such as 2K, depending on the model',
			},
		],
	},
];
