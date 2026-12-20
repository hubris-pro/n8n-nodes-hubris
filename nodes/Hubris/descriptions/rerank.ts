import type { INodeProperties } from 'n8n-workflow';
import { modelProperty } from './shared';

const show = { show: { resource: ['document'], operation: ['rerank'] } };

export const documentOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['document'] } },
	options: [
		{
			name: 'Rerank',
			value: 'rerank',
			action: 'Rerank documents',
			description: 'Sort documents by how well they answer a query, most relevant first',
		},
	],
	default: 'rerank',
};

export const documentFields: INodeProperties[] = [
	modelProperty('searchRerankModels', 'cohere/rerank-v3.5', show),
	{
		displayName: 'Query',
		name: 'query',
		type: 'string',
		default: '',
		required: true,
		description: 'The query the documents are sorted by',
		displayOptions: show,
	},
	{
		displayName: 'Documents',
		name: 'documents',
		type: 'string',
		typeOptions: { rows: 5 },
		default: '',
		required: true,
		description:
			"One document per line, or a JSON array of strings or objects: {\"text\": \"…\"}, or {\"text\": \"…\", \"image\": \"https://…\"} (an image URL or data URI) for models marked 'text and images'. Up to 1000 documents.",
		displayOptions: show,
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
				displayName: 'Top N',
				name: 'topN',
				type: 'number',
				default: 0,
				typeOptions: { minValue: 0 },
				description: 'How many best documents to return. 0 returns all of them.',
			},
		],
	},
];
