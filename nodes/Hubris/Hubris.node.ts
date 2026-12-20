import type {
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { getVoicesForSelectedModel, searchModels } from './lib/models';
import { accountFields, accountOperations } from './descriptions/account';
import { audioOperations, audioSpeechFields, audioTranscribeFields } from './descriptions/audio';
import { decisionsFields, decisionsOperations } from './descriptions/decisions';
import { embeddingsFields, embeddingsOperations } from './descriptions/embeddings';
import { imageFields, imageOperations } from './descriptions/image';
import { documentFields, documentOperations } from './descriptions/rerank';
import { textChatFields, textOperations, textResponsesFields } from './descriptions/text';
import { videoGenerateFields, videoGetFields, videoOperations } from './descriptions/video';
import { youtubeFields, youtubeOperations } from './descriptions/youtube';
import * as account from './operations/account';
import * as audio from './operations/audio';
import * as decisions from './operations/decisions';
import * as embeddings from './operations/embeddings';
import * as image from './operations/image';
import * as rerank from './operations/rerank';
import * as text from './operations/text';
import type { OperationHandler } from './operations/types';
import * as video from './operations/video';
import * as youtube from './operations/youtube';

const operations: Record<string, OperationHandler> = {
	'account.getCredits': account.getCredits,
	'account.getKey': account.getKey,
	'account.getTransactions': account.getTransactions,
	'account.getUsage': account.getUsage,
	'audio.speech': audio.speech,
	'audio.transcribe': audio.transcribe,
	'decisions.ask': decisions.ask,
	'embeddings.embed': embeddings.embed,
	'image.generate': image.generate,
	'document.rerank': rerank.rerank,
	'text.chat': text.chat,
	'text.responses': text.responses,
	'video.generate': video.generate,
	'video.get': video.get,
	'youtube.transcribe': youtube.transcribe,
};

export class Hubris implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Hubris',
		name: 'hubris',
		icon: { light: 'file:../../icons/hubris.svg', dark: 'file:../../icons/hubris.dark.svg' },
		group: ['transform'],
		version: [1],
		subtitle: '={{ $parameter["operation"] + ": " + $parameter["resource"] }}',
		description:
			'Chat, images, audio, video, YouTube transcripts, embeddings, rerank and decisions from 500+ models with one Hubris API key',
		defaults: { name: 'Hubris' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'hubrisApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Audio', value: 'audio' },
					{ name: 'Decision', value: 'decisions' },
					{ name: 'Document', value: 'document' },
					{ name: 'Embedding', value: 'embeddings' },
					{ name: 'Image', value: 'image' },
					{ name: 'Text', value: 'text' },
					{ name: 'Video', value: 'video' },
					{ name: 'YouTube', value: 'youtube' },
				],
				default: 'text',
			},
			textOperations,
			...textChatFields,
			...textResponsesFields,
			embeddingsOperations,
			...embeddingsFields,
			documentOperations,
			...documentFields,
			decisionsOperations,
			...decisionsFields,
			imageOperations,
			...imageFields,
			audioOperations,
			...audioTranscribeFields,
			...audioSpeechFields,
			videoOperations,
			...videoGenerateFields,
			...videoGetFields,
			youtubeOperations,
			...youtubeFields,
			accountOperations,
			...accountFields,
		],
	};

	methods = {
		loadOptions: {
			async getVoices(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return getVoicesForSelectedModel(this);
			},
		},
		listSearch: {
			async searchTextModels(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				return searchModels(this, 'text', filter);
			},
			async searchEmbeddingModels(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				return searchModels(this, 'embeddings', filter);
			},
			async searchImageModels(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				return searchModels(this, 'image', filter);
			},
			async searchTranscriptionModels(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				return searchModels(this, 'transcription', filter);
			},
			async searchSpeechModels(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				return searchModels(this, 'speech', filter);
			},
			async searchVideoModels(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				return searchModels(this, 'video', filter);
			},
			async searchRerankModels(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				return searchModels(this, 'rerank', filter);
			},
			async searchDecisionModels(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				return searchModels(this, 'decisions', filter);
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;
		const handler = operations[`${resource}.${operation}`];
		if (!handler) {
			throw new NodeOperationError(
				this.getNode(),
				`Unsupported operation: ${resource}.${operation}`,
			);
		}

		const returnData: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			try {
				returnData.push(...(await handler(this, i)));
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				const known = error instanceof NodeApiError || error instanceof NodeOperationError;
				const wrapped = known
					? (error as NodeApiError | NodeOperationError)
					: new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				throw wrapped;
			}
		}
		return [returnData];
	}
}
