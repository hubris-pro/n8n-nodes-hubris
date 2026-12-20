import type { IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

/**
 * A setting the node refuses before sending a request: what happened (naming the
 * parameter) and how to fix it, as the n8n UX guidelines ask for errors.
 */
export interface Issue {
	message: string;
	description: string;
}

export function issueError(ctx: IExecuteFunctions, itemIndex: number, issue: Issue): NodeOperationError {
	return new NodeOperationError(ctx.getNode(), issue.message, {
		itemIndex,
		description: issue.description,
	});
}

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
