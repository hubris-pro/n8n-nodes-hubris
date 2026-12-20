import type { INodeProperties } from 'n8n-workflow';
import { modelProperty } from './shared';

const show = { show: { resource: ['decisions'], operation: ['ask'] } };

export const decisionsOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['decisions'] } },
	options: [
		{
			name: 'Ask',
			value: 'ask',
			action: 'Ask decision questions',
			description: 'Get decisions on yes/no, choice and scale questions, with probabilities',
		},
	],
	default: 'ask',
};

export const decisionsFields: INodeProperties[] = [
	modelProperty('searchDecisionModels', 'typesafe/jev-1.13', show),
	{
		displayName: 'State',
		name: 'state',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		required: true,
		description:
			'The data the questions are about: a customer email, a lead card, another model answer. JSON objects and arrays are sent as JSON.',
		displayOptions: show,
	},
	{
		displayName: 'Questions',
		name: 'questions',
		type: 'json',
		default:
			'{\n  "is_urgent": { "type": "noul", "instructions": "Does the customer report an urgent problem?" },\n  "department": {\n    "type": "choice",\n    "instructions": "Which department should answer?",\n    "criteria": { "billing": "Payments and invoices", "tech": "Outages and errors", "sales": "Plans" }\n  }\n}',
		required: true,
		description:
			'Questions by key. Type noul is yes/no, choice picks one of the criteria keys, score places the state on a scale of criteria levels. All questions are answered in one request.',
		displayOptions: show,
	},
];
