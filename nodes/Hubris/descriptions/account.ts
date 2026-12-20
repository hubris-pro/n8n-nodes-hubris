import type { INodeProperties } from 'n8n-workflow';

const show = (operation: string) => ({ show: { resource: ['account'], operation: [operation] } });

export const accountOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['account'] } },
	options: [
		{
			name: 'Get Credits',
			value: 'getCredits',
			action: 'Get account balances',
			description: 'Main and bonus balance of the account (/credits). Needs a management key.',
		},
		{
			name: 'Get Key Info',
			value: 'getKey',
			action: 'Get API key info and balance',
			description: 'Spending limit, period usage and account balance of the current key (/key)',
		},
		{
			name: 'Get Transactions',
			value: 'getTransactions',
			action: 'Get account transactions',
			description: 'Top-ups, charges, refunds and bonuses, newest first (/transactions). Needs a management key.',
		},
		{
			name: 'Get Usage',
			value: 'getUsage',
			action: 'Get spending for a period',
			description: 'Requests, tokens and cost for a period, optionally by hour or day (/usage)',
		},
	],
	default: 'getKey',
};

const TRANSACTION_TYPES = [
	{ name: 'Adjustment', value: 'adjustment' },
	{ name: 'Bonus', value: 'bonus' },
	{ name: 'Bonus Accrual', value: 'bonus_accrual' },
	{ name: 'Bonus Expire', value: 'bonus_expire' },
	{ name: 'Bonus Spend', value: 'bonus_spend' },
	{ name: 'Referral Bonus', value: 'referral_bonus' },
	{ name: 'Refund', value: 'refund' },
	{ name: 'Top-Up', value: 'topup' },
	{ name: 'Usage', value: 'usage' },
	{ name: 'Video Precharge', value: 'video_precharge' },
	{ name: 'Video Reconcile', value: 'video_reconcile' },
];

export const accountFields: INodeProperties[] = [
	{
		displayName: 'Period',
		name: 'period',
		type: 'options',
		default: '30d',
		options: [
			{ name: 'Custom Range', value: 'custom' },
			{ name: 'Last 24 Hours', value: '24h' },
			{ name: 'Last 30 Days', value: '30d' },
			{ name: 'Last 7 Days', value: '7d' },
			{ name: 'Month to Date', value: 'mtd', description: 'Since the 1st of the current month, UTC' },
			{ name: 'Today', value: 'today', description: 'Since 00:00 UTC' },
		],
		displayOptions: show('getUsage'),
	},
	{
		displayName: 'From',
		name: 'from',
		type: 'dateTime',
		default: '',
		required: true,
		description: 'Start of the period. The range is up to 365 days.',
		displayOptions: { show: { ...show('getUsage').show, period: ['custom'] } },
	},
	{
		displayName: 'To',
		name: 'to',
		type: 'dateTime',
		default: '',
		required: true,
		description: 'End of the period',
		displayOptions: { show: { ...show('getUsage').show, period: ['custom'] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('getUsage'),
		options: [
			{
				displayName: 'Granularity',
				name: 'granularity',
				type: 'options',
				default: 'day',
				options: [
					{ name: 'Day', value: 'day' },
					{ name: 'Hour', value: 'hour' },
				],
				description: "Adds 'buckets': requests and cost by hour or by day",
			},
			{
				displayName: 'Group By',
				name: 'group_by',
				type: 'options',
				default: 'model',
				options: [
					{ name: 'Key', value: 'key' },
					{ name: 'Model', value: 'model' },
				],
				description: "Adds 'by_key' or 'by_model'. Needs a management key.",
			},
			{
				displayName: 'Key ID',
				name: 'key_id',
				type: 'string',
				default: '',
				placeholder: 'e.g. 3f9c1a7b-2d4e-4f60-a1b2-c3d4e5f60718',
				description: 'Only the spending of this API key of the account. Needs a management key.',
			},
		],
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: show('getTransactions'),
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		default: 50,
		typeOptions: { minValue: 1, numberPrecision: 0 },
		description: 'Max number of results to return',
		displayOptions: { show: { ...show('getTransactions').show, returnAll: [false] } },
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('getTransactions'),
		options: [
			{
				displayName: 'From',
				name: 'from',
				type: 'dateTime',
				default: '',
				description: 'Only transactions created at or after this time',
			},
			{
				displayName: 'To',
				name: 'to',
				type: 'dateTime',
				default: '',
				description: 'Only transactions created at or before this time',
			},
			{
				displayName: 'Type',
				name: 'type',
				type: 'options',
				default: 'topup',
				options: TRANSACTION_TYPES,
			},
		],
	},
];
