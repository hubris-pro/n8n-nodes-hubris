/** Detect the image type of a generated picture by its magic bytes. Falls back to PNG. */
export function detectImageMime(buffer: Buffer): { mime: string; ext: string } {
	if (
		buffer.length >= 4 &&
		buffer[0] === 0x89 &&
		buffer[1] === 0x50 &&
		buffer[2] === 0x4e &&
		buffer[3] === 0x47
	) {
		return { mime: 'image/png', ext: 'png' };
	}
	if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
		return { mime: 'image/jpeg', ext: 'jpg' };
	}
	if (
		buffer.length >= 12 &&
		buffer.toString('latin1', 0, 4) === 'RIFF' &&
		buffer.toString('latin1', 8, 12) === 'WEBP'
	) {
		return { mime: 'image/webp', ext: 'webp' };
	}
	return { mime: 'image/png', ext: 'png' };
}

const AUDIO_FORMATS = new Set(['wav', 'mp3', 'flac', 'm4a', 'ogg', 'webm', 'aac']);
const MIME_TO_FORMAT: Record<string, string> = {
	'audio/mpeg': 'mp3',
	'audio/mp3': 'mp3',
	'audio/wav': 'wav',
	'audio/x-wav': 'wav',
	'audio/wave': 'wav',
	'audio/flac': 'flac',
	'audio/x-flac': 'flac',
	'audio/mp4': 'm4a',
	'audio/x-m4a': 'm4a',
	'audio/ogg': 'ogg',
	'audio/webm': 'webm',
	'audio/aac': 'aac',
};

/** Audio format accepted by /audio/transcriptions, derived from the file name or MIME type. */
export function audioFormatFromBinary(binary: {
	fileName?: string;
	mimeType?: string;
}): string | undefined {
	const ext = binary.fileName?.split('.').pop()?.toLowerCase();
	if (ext && AUDIO_FORMATS.has(ext)) return ext;
	const mime = binary.mimeType?.split(';')[0].trim().toLowerCase();
	if (mime && MIME_TO_FORMAT[mime]) return MIME_TO_FORMAT[mime];
	return undefined;
}

export function dataUrlFromBinary(buffer: Buffer, mimeType: string): string {
	return `data:${mimeType};base64,${buffer.toString('base64')}`;
}

/** Values of `input_audio.format` in /chat/completions. */
export const CHAT_AUDIO_FORMATS = [
	'wav',
	'mp3',
	'aiff',
	'aac',
	'ogg',
	'flac',
	'm4a',
	'pcm16',
	'pcm24',
] as const;

const CHAT_AUDIO_EXT: Record<string, string> = {
	wav: 'wav',
	mp3: 'mp3',
	aiff: 'aiff',
	aif: 'aiff',
	aac: 'aac',
	ogg: 'ogg',
	oga: 'ogg',
	opus: 'ogg',
	flac: 'flac',
	m4a: 'm4a',
};

/**
 * Format of a voice recording for a chat message, from the file extension first,
 * then the MIME type. WebM has no chat format: such files go to Transcribe instead.
 */
export function chatAudioFormatFromBinary(binary: {
	fileName?: string;
	mimeType?: string;
}): string | undefined {
	const ext = binary.fileName?.split('.').pop()?.toLowerCase();
	if (ext && CHAT_AUDIO_EXT[ext]) return CHAT_AUDIO_EXT[ext];
	const mime = binary.mimeType?.split(';')[0].trim().toLowerCase();
	const fromMime = mime ? MIME_TO_FORMAT[mime] : undefined;
	if (fromMime && fromMime !== 'webm') return fromMime;
	if (mime === 'audio/aiff' || mime === 'audio/x-aiff') return 'aiff';
	return undefined;
}

/** Wrap raw 16-bit little-endian mono PCM into a WAV container so the file plays anywhere. */
export function wavFromPcm16(pcm: Buffer, sampleRate = 24000): Buffer {
	const header = Buffer.alloc(44);
	header.write('RIFF', 0, 'latin1');
	header.writeUInt32LE(36 + pcm.length, 4);
	header.write('WAVE', 8, 'latin1');
	header.write('fmt ', 12, 'latin1');
	header.writeUInt32LE(16, 16);
	header.writeUInt16LE(1, 20);
	header.writeUInt16LE(1, 22);
	header.writeUInt32LE(sampleRate, 24);
	header.writeUInt32LE(sampleRate * 2, 28);
	header.writeUInt16LE(2, 32);
	header.writeUInt16LE(16, 34);
	header.write('data', 36, 'latin1');
	header.writeUInt32LE(pcm.length, 40);
	return Buffer.concat([header, pcm]);
}

const MIME_EXT: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/webp': 'webp',
	'image/gif': 'gif',
	'image/svg+xml': 'svg',
};

/** MIME type and extension of a generated image: the API's `media_type` first, magic bytes otherwise. */
export function imageMimeOf(buffer: Buffer, mediaType?: string): { mime: string; ext: string } {
	const mime = mediaType?.split(';')[0].trim().toLowerCase();
	if (mime && MIME_EXT[mime]) return { mime, ext: MIME_EXT[mime] };
	return detectImageMime(buffer);
}
