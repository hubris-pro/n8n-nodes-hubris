import type { INodeProperties } from 'n8n-workflow';
import { modelProperty } from './shared';

const show = { show: { resource: ['embeddings'], operation: ['embed'] } };

export const embeddingsOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['embeddings'] } },
	options: [
		{
			name: 'Embed',
			value: 'embed',
			action: 'Create embeddings',
			description: 'Turn text, or text with pictures, into a vector (/embeddings)',
		},
	],
	default: 'embed',
};

export const embeddingsFields: INodeProperties[] = [
	modelProperty('searchEmbeddingModels', 'openai/text-embedding-3-small', show),
	{
		displayName: 'Input',
		name: 'input',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		description:
			"Text to embed, or a JSON array of strings for a batch. With 'Input Images' the text is optional, and the text and pictures make one vector.",
		displayOptions: show,
	},
	{
		displayName: 'Input Images',
		name: 'inputImages',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Input Image',
		default: {},
		description: "Pictures to embed together with the text, on models marked 'text and images' in the list",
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
				displayName: 'Dimensions',
				name: 'dimensions',
				type: 'number',
				default: 0,
				typeOptions: { minValue: 0 },
				description:
					'Reduced vector size (text-embedding-3 models only). 0 keeps the model default.',
			},
			{
				displayName: 'Encoding Format',
				name: 'encodingFormat',
				type: 'options',
				default: 'float',
				options: [
					{ name: 'Base64', value: 'base64' },
					{ name: 'Float', value: 'float' },
				],
				description: 'How the vector is returned',
			},
		],
	},
];
