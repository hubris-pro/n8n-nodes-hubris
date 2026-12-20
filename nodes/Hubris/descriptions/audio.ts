import type { INodeProperties } from 'n8n-workflow';
import { binaryPropertyOutput, modelProperty } from './shared';

const show = (operation: string) => ({ show: { resource: ['audio'], operation: [operation] } });

export const audioOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['audio'] } },
	options: [
		{
			name: 'Generate Speech',
			value: 'speech',
			action: 'Convert text to speech',
			description: 'Text to speech (/audio/speech)',
		},
		{
			name: 'Transcribe',
			value: 'transcribe',
			action: 'Transcribe audio to text',
			description: 'Speech to text (/audio/transcriptions)',
		},
	],
	default: 'transcribe',
};

export const audioTranscribeFields: INodeProperties[] = [
	modelProperty('searchTranscriptionModels', 'openai/whisper-1', show('transcribe')),
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		hint: 'The name of the input binary field containing the audio file',
		displayOptions: show('transcribe'),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('transcribe'),
		options: [
			{
				displayName: 'Identify Speakers',
				name: 'diarize',
				type: 'boolean',
				default: false,
				description:
					"Whether to label who speaks. With Verbose JSON the speaker number is in segments[].speaker and words[].speaker. Only models with 'speaker labels' in the list.",
			},
			{
				displayName: 'Key Terms',
				name: 'keyterms',
				type: 'string',
				typeOptions: { rows: 2 },
				default: '',
				placeholder: 'e.g. Hubris, n8n, Wildberries',
				description:
					'Names and terms the model should recognize, comma- or newline-separated (up to 1000; the model limit is shown in the list)',
			},
			{
				displayName: 'Language',
				name: 'language',
				type: 'string',
				default: '',
				placeholder: 'e.g. en',
				description: 'Language of the audio as an ISO-639-1 code. Improves accuracy and speed.',
			},
			{
				displayName: 'Prompt',
				name: 'prompt',
				type: 'string',
				default: '',
				description: 'Text to guide the style of the transcript, such as names or terms',
			},
			{
				displayName: 'Response Format',
				name: 'responseFormat',
				type: 'options',
				default: 'json',
				options: [
					{ name: 'JSON', value: 'json' },
					{ name: 'Verbose JSON', value: 'verbose_json' },
				],
				description: 'Verbose JSON adds language, duration and timestamped segments when the model supports it',
			},
			{
				displayName: 'Temperature',
				name: 'temperature',
				type: 'number',
				default: 0,
				typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 2 },
				description: 'Sampling temperature between 0 and 1',
			},
			{
				displayName: 'Timestamp Granularities',
				name: 'timestampGranularities',
				type: 'multiOptions',
				default: [],
				options: [
					{ name: 'Segment', value: 'segment', description: 'Start and end of each phrase in segments[]' },
					{ name: 'Word', value: 'word', description: 'Start and end of each word in words[]' },
				],
				description:
					"Timestamps to add to Verbose JSON, on models marked 'timestamps' in the list. Set 'Response Format' to Verbose JSON.",
			},
		],
	},
];

export const audioSpeechFields: INodeProperties[] = [
	modelProperty('searchSpeechModels', 'microsoft/mai-voice-2-flash', show('speech')),
	{
		displayName: 'Text',
		name: 'input',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		required: true,
		description: 'Text to convert to speech. Billed per character.',
		displayOptions: show('speech'),
	},
	{
		displayName: 'Voice Name or ID',
		name: 'voice',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getVoices', loadOptionsDependsOn: ['model.value'] },
		default: '',
		description:
			'Voices of the selected model. Choose \'None\' when \'Input References\' set the voice. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('speech'),
	},
	{
		displayName: 'Input References',
		name: 'inputReferences',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Reference',
		default: {},
		description:
			"Samples for models marked 'voice samples' in the list: recordings of the voice to speak with (up to the number shown there), or one picture to match a voice to, or one video to make sound for. With samples, set 'Voice' to 'None'.",
		displayOptions: show('speech'),
		options: [
			{
				name: 'items',
				displayName: 'Reference',
				values: [
					{
						displayName: 'Content',
						name: 'kind',
						type: 'options',
						default: 'audio',
						options: [
							{ name: 'Image', value: 'image', description: 'A voice that matches the picture' },
							{
								name: 'Video',
								value: 'video',
								description: 'Speech, sound effects and music for the video. HTTPS link only.',
							},
							{ name: 'Voice Sample', value: 'audio', description: 'A recording of the voice to speak with' },
						],
					},
					{
						displayName: 'Content Source',
						name: 'source',
						type: 'options',
						// 'url' by default: for a video this field is hidden, and its default decides
						// whether n8n keeps the URL below.
						default: 'url',
						options: [
							{ name: 'Binary Field', value: 'binary' },
							{ name: 'URL', value: 'url' },
						],
						displayOptions: { show: { kind: ['audio', 'image'] } },
					},
					{
						displayName: 'Input Binary Field',
						name: 'binaryPropertyName',
						type: 'string',
						default: 'data',
						hint: 'The name of the input binary field with the file, up to 20 MB',
						displayOptions: { show: { kind: ['audio', 'image'], source: ['binary'] } },
					},
					{
						displayName: 'URL',
						name: 'url',
						type: 'string',
						default: '',
						placeholder: 'e.g. https://example.com/voice.wav',
						description: 'Public HTTPS link to the file, up to 2048 characters',
						displayOptions: { hide: { source: ['binary'] } },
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
		displayOptions: show('speech'),
		options: [
			{
				displayName: 'Instructions',
				name: 'instructions',
				type: 'string',
				typeOptions: { rows: 2 },
				default: '',
				placeholder: 'e.g. Calm and warm, like an evening news anchor',
				description:
					"How to speak, in plain words. Only models with 'instructions' in the list.",
			},
			binaryPropertyOutput('data'),
			{
				displayName: 'Response Format',
				name: 'responseFormat',
				type: 'options',
				default: 'mp3',
				options: [
					{ name: 'MP3', value: 'mp3' },
					{ name: 'PCM (16-Bit LE)', value: 'pcm' },
					{ name: 'WAV', value: 'wav' },
				],
				description:
					'Audio container of the output file. When not set, MP3 is used, or WAV for models without MP3. PCM is raw 16-bit audio without a header.',
			},
			{
				displayName: 'Separate Tracks',
				name: 'separateTracks',
				type: 'boolean',
				default: false,
				description:
					"Whether to split one recording into speech, sound effects and music (models marked 'splits tracks'). Put exactly one voice sample, WAV or MP3 from 2 seconds to 6 minutes, in 'Input References'. Each track comes in its own binary field.",
			},
			{
				displayName: 'Speed',
				name: 'speed',
				type: 'number',
				default: 1,
				typeOptions: { minValue: 0.25, maxValue: 4, numberPrecision: 2 },
				description:
					'Playback speed multiplier. Each model has its own range, shown in the list (for example "speed 0.5–2").',
			},
		],
	},
];
