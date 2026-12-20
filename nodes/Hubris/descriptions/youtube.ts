import type { INodeProperties } from 'n8n-workflow';

const show = { show: { resource: ['youtube'], operation: ['transcribe'] } };

export const youtubeOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['youtube'] } },
	options: [
		{
			name: 'Transcribe',
			value: 'transcribe',
			action: 'Transcribe a video',
			description: 'Get a timestamped transcript or a summary of a public video by its link',
		},
	],
	default: 'transcribe',
};

export const youtubeFields: INodeProperties[] = [
	{
		displayName: 'Video URL',
		name: 'url',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. https://youtu.be/ITL6WqcV6sE',
		description:
			'Link to a public video: youtube.com/watch?v=…, youtu.be/…, youtube.com/shorts/… or youtube.com/live/…. Private, unlisted, live and over 4-hour videos are refused for free.',
		displayOptions: show,
	},
	{
		displayName: 'Mode',
		name: 'mode',
		type: 'options',
		default: 'exact',
		options: [
			{
				name: 'Exact',
				value: 'exact',
				description: 'Word-for-word transcript, each line with an [HH:MM:SS] timestamp',
			},
			{
				name: 'Fast',
				value: 'fast',
				description:
					'Summary and key points with approximate timestamps: faster and several times cheaper on long videos',
			},
		],
		displayOptions: show,
	},
	{
		displayName: 'Identify Speakers',
		name: 'diarize',
		type: 'boolean',
		default: false,
		description:
			'Whether to label each line with its speaker ("Speaker 1:", or the name if it is heard in the video)',
		displayOptions: { show: { ...show.show, mode: ['exact'] } },
	},
	{
		displayName:
			'An hour-long video takes a few minutes in Exact mode. The answer comes in one piece; cost_rub shows what was charged.',
		name: 'youtubeNotice',
		type: 'notice',
		default: '',
		displayOptions: show,
	},
];
