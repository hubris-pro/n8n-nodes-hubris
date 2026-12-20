import type { INodeProperties } from 'n8n-workflow';
import { modelProperty } from './shared';

const show = (operation: string) => ({ show: { resource: ['text'], operation: [operation] } });

export const textOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['text'] } },
	options: [
		{
			name: 'Chat',
			value: 'chat',
			action: 'Send a chat completion request',
			description: 'Chat Completions API (/chat/completions)',
		},
		{
			name: 'Response',
			value: 'responses',
			action: 'Create a response',
			description: 'Responses API (/responses)',
		},
	],
	default: 'chat',
};

const reasoningEffortOption: INodeProperties = {
	displayName: 'Reasoning Effort',
	name: 'reasoningEffort',
	type: 'options',
	default: 'default',
	options: [
		{ name: 'Default', value: 'default' },
		{ name: 'Extra High', value: 'xhigh' },
		{ name: 'High', value: 'high' },
		{ name: 'Low', value: 'low' },
		{ name: 'Max', value: 'max' },
		{ name: 'Medium', value: 'medium' },
		{ name: 'Minimal', value: 'minimal' },
		{ name: 'None', value: 'none' },
	],
	description: 'How much the model should think before answering (reasoning models only)',
};

const timeoutOption: INodeProperties = {
	displayName: 'Timeout (Seconds)',
	name: 'timeout',
	type: 'number',
	default: 300,
	typeOptions: { minValue: 1 },
	description: 'How long to wait for the model before failing',
};

const toolsOption: INodeProperties = {
	displayName: 'Tools (JSON)',
	name: 'toolsJson',
	type: 'json',
	default: '',
	description:
		'Array of tool definitions in OpenAI format. Tool calls are returned as-is, without executing them.',
};

const jsonSchemaOption: INodeProperties = {
	displayName: 'JSON Schema',
	name: 'jsonSchema',
	type: 'json',
	default: '',
	description: 'JSON Schema the answer must follow. The parsed answer is added to the output.',
};

export const textChatFields: INodeProperties[] = [
	modelProperty('searchTextModels', 'anthropic/claude-sonnet-5', show('chat')),
	{
		displayName: 'Prompt Mode',
		name: 'promptMode',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Simple', value: 'simple', description: 'System prompt plus a user prompt' },
			{
				name: 'Messages (JSON)',
				value: 'messages',
				description: 'Full messages array in OpenAI format',
			},
		],
		default: 'simple',
		displayOptions: show('chat'),
	},
	{
		displayName: 'System Prompt',
		name: 'systemPrompt',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		displayOptions: { show: { resource: ['text'], operation: ['chat'], promptMode: ['simple'] } },
	},
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		required: true,
		displayOptions: { show: { resource: ['text'], operation: ['chat'], promptMode: ['simple'] } },
	},
	{
		displayName: 'Attachments',
		name: 'attachments',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Attachment',
		default: {},
		description:
			'Files sent with the prompt, each as a separate part of the message: PDF and other documents, images, video and voice recordings',
		displayOptions: { show: { resource: ['text'], operation: ['chat'], promptMode: ['simple'] } },
		options: [
			{
				name: 'items',
				displayName: 'Attachment',
				values: [
					{
						displayName: 'Attachment',
						name: 'type',
						type: 'options',
						default: 'file',
						options: [
							{
								name: 'Audio',
								value: 'audio',
								description: 'Voice recording for models that accept audio',
							},
							{
								name: 'File (PDF)',
								value: 'file',
								description: 'PDF or another document',
							},
							{
								name: 'Image',
								value: 'image',
								description: 'Picture for vision models',
							},
							{
								name: 'Video',
								value: 'video',
								description: 'YouTube link or video file for models that watch video',
							},
						]
					},
					{
						displayName: 'Attachment Source',
						name: 'source',
						type: 'options',
						default: 'binary',
						options: [
							{
								name: 'Binary Field',
								value: 'binary',
							},
							{
								name: 'URL',
								value: 'url',
							},
					]
					},
					{
						displayName: 'Audio Format',
						name: 'audioFormat',
						type: 'options',
						default: 'auto',
						options: [
							{
								name: 'AAC',
								value: 'aac',
							},
							{
								name: 'AIFF',
								value: 'aiff',
							},
							{
								name: 'Auto (From File Name)',
								value: 'auto',
							},
							{
								name: 'FLAC',
								value: 'flac',
							},
							{
								name: 'M4A',
								value: 'm4a',
							},
							{
								name: 'MP3',
								value: 'mp3',
							},
							{
								name: 'OGG',
								value: 'ogg',
							},
							{
								name: 'PCM 16-Bit',
								value: 'pcm16',
							},
							{
								name: 'PCM 24-Bit',
								value: 'pcm24',
							},
							{
								name: 'WAV',
								value: 'wav',
							},
					],
						description: 'OpenAI models do not accept FLAC and AAC',
					},
					{
						displayName: 'File Name',
						name: 'fileName',
						type: 'string',
						default: '',
						placeholder: 'e.g. contract.pdf',
						description: 'Name of the document. Defaults to the name of the binary file.',
					},
					{
						displayName: 'Image Detail',
						name: 'imageDetail',
						type: 'options',
						default: 'auto',
						options: [
							{
								name: 'Auto',
								value: 'auto',
							},
							{
								name: 'High',
								value: 'high',
							},
							{
								name: 'Low',
								value: 'low',
							},
					]
					},
					{
						displayName: 'Input Binary Field',
						name: 'binaryPropertyName',
						type: 'string',
						default: 'data',
							hint:	'The name of the input binary field with the file',
					},
					{
						displayName: 'URL',
						name: 'url',
						type: 'string',
						default: '',
						placeholder: 'e.g. https://youtu.be/ITL6WqcV6sE',
						description: 'Public HTTPS link:\ta YouTube video, a PDF or an image',
					},
					{
						displayName: 'Video Processing',
						name: 'processing',
						type: 'options',
						default: 'default',
						options: [
							{
								name: 'Default',
								value: 'default',
								description: 'Let the model decide',
							},
							{
								name: 'Agentic',
								value: 'agentic',
								description: 'The model moves through the video itself. Cheaper on long videos.',
							},
							{
								name: 'Static',
								value: 'static',
								description: 'The model watches the whole video at a fixed frame rate',
							},
					],
						description: 'How Gemini models process the video',
					},
			],
			},
		],
	},
	{
		displayName: 'Messages',
		name: 'messagesJson',
		type: 'json',
		default: '[{"role":"user","content":"Hello"}]',
		description: 'Array of messages in OpenAI Chat Completions format',
		displayOptions: {
			show: { resource: ['text'], operation: ['chat'], promptMode: ['messages'] },
		},
	},
	{
		displayName: 'Simplify Output',
		name: 'simplify',
		type: 'boolean',
		default: true,
		description:
			'Whether to return only the answer text, usage and cost instead of the raw API response',
		displayOptions: show('chat'),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('chat'),
		options: [
			{
				displayName: 'Fallback Models',
				name: 'models',
				type: 'string',
				default: '',
				placeholder: 'e.g. openai/gpt-4o-mini, google/gemini-3.8-flash',
				description:
					"Up to 10 model IDs, comma-separated, tried in order when the main model fails (rate limit, outage, content filter). The answer's 'model' shows which one replied; billing follows it.",
			},
			{
				displayName: 'Frequency Penalty',
				name: 'frequency_penalty',
				type: 'number',
				default: 0,
				typeOptions: { minValue: -2, maxValue: 2, numberPrecision: 2 },
				description: 'Penalizes tokens by how often they already appeared',
			},
			{
				displayName: 'Image Detail',
				name: 'imageDetail',
				type: 'options',
				default: 'auto',
				options: [
					{ name: 'Auto', value: 'auto' },
					{ name: 'High', value: 'high' },
					{ name: 'Low', value: 'low' },
				],
				description: 'Resolution the model uses to look at the input image',
			},
			{
				displayName: 'Image Input Field',
				name: 'imageBinaryProperty',
				type: 'string',
				default: '',
				description:
					'Name of the input binary field with an image to send along with the prompt (vision models)',
			},
			jsonSchemaOption,
			{
				displayName: 'Max Tokens',
				name: 'max_tokens',
				type: 'number',
				default: 0,
				typeOptions: { minValue: 0 },
				description: 'Maximum number of tokens to generate. 0 keeps the model default.',
			},
			{
				displayName: 'Parallel Tool Calls',
				name: 'parallel_tool_calls',
				type: 'boolean',
				default: false,
				description:
					"Whether the model may call several tools in one answer. Sent only when this option is added; with it off, the model calls one tool at a time.",
			},
			{
				displayName: 'Presence Penalty',
				name: 'presence_penalty',
				type: 'number',
				default: 0,
				typeOptions: { minValue: -2, maxValue: 2, numberPrecision: 2 },
				description: 'Penalizes tokens that already appeared at least once',
			},
			{
				displayName: 'Put Voice Answer in Field',
				name: 'voiceBinaryProperty',
				type: 'string',
				default: 'data',
				description: 'Name of the output binary field for the voice answer',
			},
			reasoningEffortOption,
			{
				displayName: 'Response Format',
				name: 'responseFormat',
				type: 'options',
				default: 'text',
				options: [
					{ name: 'JSON Object', value: 'json_object' },
					{ name: 'JSON Schema', value: 'json_schema' },
					{ name: 'Text', value: 'text' },
				],
				description: 'Format of the answer. JSON answers are parsed and added to the output.',
			},
			{
				displayName: 'Seed',
				name: 'seed',
				type: 'number',
				default: 0,
				typeOptions: { numberPrecision: 0 },
				description: 'Number for a more repeatable answer, on models that support it. 0 means random.',
			},
			{
				displayName: 'Stop Sequences',
				name: 'stop',
				type: 'string',
				default: '',
				description: 'Comma-separated list of sequences where the model stops generating',
			},
			{
				displayName: 'Temperature',
				name: 'temperature',
				type: 'number',
				default: 1,
				typeOptions: { minValue: 0, maxValue: 2, numberPrecision: 2 },
				description: 'Sampling temperature. Sent only when set.',
			},
			timeoutOption,
			{
				displayName: 'Tool Choice',
				name: 'tool_choice',
				type: 'options',
				default: 'auto',
				options: [
					{ name: 'Auto', value: 'auto', description: 'The model decides whether to call a tool' },
					{ name: 'None', value: 'none', description: 'Answer with text, call no tool' },
					{ name: 'Required', value: 'required', description: 'Call at least one tool' },
					{ name: 'Specific Tool', value: 'function', description: "Call the tool named in 'Tool Name'" },
				],
				description: "Whether and which tools from 'Tools (JSON)' the model must call",
			},
			{
				displayName: 'Tool Name',
				name: 'tool_name',
				type: 'string',
				default: '',
				placeholder: 'e.g. get_weather',
				description: "Name of the tool to call when 'Tool Choice' is 'Specific Tool'",
			},
			toolsOption,
			{
				displayName: 'Top P',
				name: 'top_p',
				type: 'number',
				default: 1,
				typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 2 },
				description: 'Nucleus sampling threshold. Sent only when set.',
			},
			{
				displayName: 'Voice',
				name: 'voice',
				type: 'string',
				default: 'alloy',
				description:
					'Voice of the spoken answer, for example alloy, coral or sage for openai/gpt-audio models',
			},
			{
				displayName: 'Voice Answer',
				name: 'voiceAnswer',
				type: 'boolean',
				default: false,
				description:
					'Whether the model also answers with speech (models with audio output, such as openai/gpt-audio). The sound is returned as a binary file.',
			},
			{
				displayName: 'Voice Answer Format',
				name: 'voiceFormat',
				type: 'options',
				default: 'pcm16',
				options: [
					{ name: 'MP3', value: 'mp3' },
					{ name: 'PCM16 (Saved as WAV)', value: 'pcm16' },
					{ name: 'WAV', value: 'wav' },
				],
				description: 'Format of the voice answer. PCM16 is wrapped into a WAV file at 24 kHz.',
			},
		],
	},
];

export const textResponsesFields: INodeProperties[] = [
	modelProperty('searchTextModels', 'openai/gpt-5.4-mini', show('responses')),
	{
		displayName: 'Input',
		name: 'input',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		required: true,
		description: 'Plain text, or a JSON array of input items in Responses API format',
		displayOptions: show('responses'),
	},
	{
		displayName: 'Instructions',
		name: 'instructions',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		description: 'System-level instructions for the model',
		displayOptions: show('responses'),
	},
	{
		displayName: 'Simplify Output',
		name: 'simplify',
		type: 'boolean',
		default: true,
		description:
			'Whether to return only the output text, usage and cost instead of the raw API response',
		displayOptions: show('responses'),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('responses'),
		options: [
			jsonSchemaOption,
			{
				displayName: 'Max Output Tokens',
				name: 'max_output_tokens',
				type: 'number',
				default: 0,
				typeOptions: { minValue: 0 },
				description: 'Maximum number of tokens to generate. 0 keeps the model default.',
			},
			reasoningEffortOption,
			{
				displayName: 'Temperature',
				name: 'temperature',
				type: 'number',
				default: 1,
				typeOptions: { minValue: 0, maxValue: 2, numberPrecision: 2 },
				description: 'Sampling temperature. Sent only when set.',
			},
			timeoutOption,
			toolsOption,
		],
	},
];
