import type { IDataObject } from 'n8n-workflow';
import { hubrisRequest } from '../lib/api';
import { withCostRub } from '../lib/cost';
import { issueError } from '../lib/issue';
import type { Issue } from '../lib/issue';
import type { OperationHandler } from './types';

/** An hour-long video takes minutes in exact mode; the API docs ask clients to wait at least 15. */
const TRANSCRIPTION_TIMEOUT_MS = 15 * 60_000;

export interface VideoTranscriptionParams {
	url: string;
	mode: 'exact' | 'fast';
	diarize?: boolean;
}

/** Body of POST /video/transcriptions. `diarize` only applies to exact mode. */
export function buildVideoTranscriptionBody(p: VideoTranscriptionParams): IDataObject {
	const body: IDataObject = { url: p.url.trim(), mode: p.mode };
	if (p.mode === 'exact' && p.diarize) body.diarize = true;
	return body;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);

/** The video ID of a link, by the same rule as the API: watch, youtu.be, shorts, live, embed; scheme optional. */
export function youtubeIdOf(raw: string): string | undefined {
	const s = raw.trim();
	if (!s) return undefined;
	let url: URL;
	try {
		url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
	} catch {
		return undefined;
	}
	const host = url.hostname.toLowerCase();
	let id: string | null | undefined;
	if (host === 'youtu.be' || host === 'www.youtu.be') id = url.pathname.split('/')[1];
	else if (YOUTUBE_HOSTS.has(host)) {
		id =
			url.pathname === '/watch'
				? url.searchParams.get('v')
				: /^\/(?:shorts|live|embed)\/([^/]+)/.exec(url.pathname)?.[1];
	}
	return id && VIDEO_ID.test(id) ? id : undefined;
}

/** A link the API can take, or what to fix. The API checks the video itself before charging. */
export function videoUrlError(url: string): Issue | undefined {
	if (youtubeIdOf(url)) return undefined;
	return {
		message: "'Video URL' is not a YouTube video link",
		description: 'Use a link like https://www.youtube.com/watch?v=…, https://youtu.be/…, /shorts/… or /live/….',
	};
}

export const transcribe: OperationHandler = async (ctx, i) => {
	const params: VideoTranscriptionParams = {
		url: ctx.getNodeParameter('url', i) as string,
		mode: ctx.getNodeParameter('mode', i, 'exact') as 'exact' | 'fast',
		diarize: ctx.getNodeParameter('diarize', i, false) as boolean,
	};
	const issue = videoUrlError(params.url);
	if (issue) throw issueError(ctx, i, issue);
	const response = await hubrisRequest(ctx, {
		method: 'POST',
		path: '/video/transcriptions',
		body: buildVideoTranscriptionBody(params),
		timeout: TRANSCRIPTION_TIMEOUT_MS,
	});
	return [{ json: withCostRub(response), pairedItem: { item: i } }];
};
