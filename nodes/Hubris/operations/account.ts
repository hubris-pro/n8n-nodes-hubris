import type { IDataObject, INodeExecutionData } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { hubrisRequest } from '../lib/api';
import { issueError } from '../lib/issue';
import type { Issue } from '../lib/issue';
import type { OperationHandler } from './types';

function rub(value: unknown): number | null {
	return typeof value === 'number' ? value / 100 : null;
}

export const getKey: OperationHandler = async (ctx, i) => {
	const response = await hubrisRequest<{ data: IDataObject }>(ctx, {
		method: 'GET',
		path: '/key',
	});
	const d = response.data ?? {};
	return [
		{
			json: {
				...d,
				balance_rub: rub(d.balance_kopecks),
				limit_rub: rub(d.limit_kopecks),
				spent_period_rub: rub(d.spent_period_kopecks),
			},
			pairedItem: { item: i },
		},
	];
};

export const getCredits: OperationHandler = async (ctx, i) => {
	const response = await hubrisRequest<{ data: IDataObject }>(ctx, { method: 'GET', path: '/credits' });
	const d = response.data ?? {};
	return [
		{
			json: { ...d, balance_rub: rub(d.balance_kopecks), bonus_balance_rub: rub(d.bonus_balance_kopecks) },
			pairedItem: { item: i },
		},
	];
};

const HAS_ZONE = /(?:[zZ]|[+-]\d\d:?\d\d)$/;
const LOCAL_TIME = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?)?$/;

/** Offset of a time zone from UTC at a moment, in milliseconds (Intl only, no dependencies). */
function zoneOffsetMs(utcMs: number, timeZone: string): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	}).formatToParts(new Date(utcMs));
	const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
	const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
	return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * An n8n date-time value as ISO 8601 in UTC, which the API requires. A value without a
 * zone, as the date picker gives it, is read in the workflow's time zone.
 */
export function isoTime(value: unknown, label: string, timeZone = 'UTC'): { iso?: string; issue?: Issue } {
	if (value === undefined || value === null || value === '') return {};
	const text = String(value).trim();
	const local = HAS_ZONE.test(text) ? null : LOCAL_TIME.exec(text);
	let date: Date;
	if (local) {
		const [, y, mo, d, h = '0', mi = '0', s = '0', ms = '0'] = local;
		const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s, +ms.slice(0, 3).padEnd(3, '0'));
		let utc = wall - zoneOffsetMs(wall, timeZone);
		utc = wall - zoneOffsetMs(utc, timeZone);
		date = new Date(utc);
	} else {
		date = new Date(text);
	}
	if (Number.isNaN(date.getTime())) {
		return {
			issue: {
				message: `'${label}' is not a date and time`,
				description: 'Pick a date in the field, or use an ISO 8601 value such as 2026-12-01T00:00:00Z.',
			},
		};
	}
	return { iso: date.toISOString() };
}

const DAY_MS = 86_400_000;

/** Query of GET /usage: a period shortcut, or from and to for a custom range (up to 365 days). */
export function usageQuery(
	period: string,
	from: unknown,
	to: unknown,
	options: IDataObject,
	timeZone = 'UTC',
): { qs?: IDataObject; issue?: Issue } {
	const qs: IDataObject = {};
	if (period === 'custom') {
		const start = isoTime(from, 'From', timeZone);
		const end = isoTime(to, 'To', timeZone);
		const issue = start.issue ?? end.issue;
		if (issue) return { issue };
		if (!start.iso || !end.iso) {
			return { issue: { message: "'From' and 'To' are required for a custom range", description: 'Set both dates.' } };
		}
		const span = Date.parse(end.iso) - Date.parse(start.iso);
		if (span <= 0) {
			return { issue: { message: "'From' must be before 'To'", description: 'Swap the dates, or widen the range.' } };
		}
		if (span > 365 * DAY_MS) {
			return {
				issue: {
					message: "The range from 'From' to 'To' is longer than 365 days",
					description: 'Split it into periods of up to 365 days.',
				},
			};
		}
		qs.from = start.iso;
		qs.to = end.iso;
	} else {
		qs.period = period;
	}
	for (const key of ['granularity', 'group_by', 'key_id'] as const) {
		const value = typeof options[key] === 'string' ? (options[key] as string).trim() : '';
		if (value) qs[key] = value;
	}
	return { qs };
}

export const getUsage: OperationHandler = async (ctx, i) => {
	const period = ctx.getNodeParameter('period', i, '30d') as string;
	const built = usageQuery(
		period,
		ctx.getNodeParameter('from', i, ''),
		ctx.getNodeParameter('to', i, ''),
		ctx.getNodeParameter('options', i, {}) as IDataObject,
		ctx.getTimezone(),
	);
	if (built.issue) throw issueError(ctx, i, built.issue);
	const response = await hubrisRequest(ctx, { method: 'GET', path: '/usage', qs: built.qs });
	return [{ json: response, pairedItem: { item: i } }];
};

/** The API page size limit of GET /transactions. */
const PAGE_SIZE = 100;

export const getTransactions: OperationHandler = async (ctx, i) => {
	const returnAll = ctx.getNodeParameter('returnAll', i, false) as boolean;
	const limit = returnAll ? Infinity : (ctx.getNodeParameter('limit', i, 50) as number);
	const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
	const qs: IDataObject = {};
	if (typeof filters.type === 'string' && filters.type) qs.type = filters.type;
	for (const [key, label] of [
		['from', 'From'],
		['to', 'To'],
	] as const) {
		const time = isoTime(filters[key], label, ctx.getTimezone());
		if (time.issue) throw issueError(ctx, i, time.issue);
		if (time.iso) qs[key] = time.iso;
	}
	// The list is newest first and paged by offset: fixing the end keeps new charges made
	// while paging from shifting the pages.
	if (!qs.to) qs.to = new Date().toISOString();

	const out: INodeExecutionData[] = [];
	let offset = 0;
	for (;;) {
		const size = Math.min(PAGE_SIZE, limit - out.length);
		let page: { data?: IDataObject[]; has_more?: boolean };
		try {
			page = await hubrisRequest(ctx, { method: 'GET', path: '/transactions', qs: { ...qs, offset, limit: size } });
		} catch (error) {
			if (out.length && error instanceof NodeApiError && error.httpCode === '429') {
				throw issueError(ctx, i, {
					message: `The transaction list hit the API limit of 60 pages a minute after ${out.length} transactions`,
					description: "Narrow the list with 'From', 'To' or 'Type' in 'Filters', or turn off 'Return All' and set a 'Limit'.",
				});
			}
			const known = error instanceof NodeApiError || error instanceof NodeOperationError;
			const wrapped = known ? error : new NodeOperationError(ctx.getNode(), error as Error, { itemIndex: i });
			throw wrapped;
		}
		const rows = page.data ?? [];
		for (const row of rows) {
			out.push({
				json: { ...row, amount_rub: rub(row.amount_kopecks), balance_after_rub: rub(row.balance_after_kopecks) },
				pairedItem: { item: i },
			});
		}
		offset += rows.length;
		if (!page.has_more || !rows.length || out.length >= limit) break;
	}
	return out;
};
